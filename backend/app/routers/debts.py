"""Debts API router — customer and supplier debts."""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.debt import CustomerDebt, SupplierDebt, DebtPayment
from app.models.user import User
from app.schemas.debt import (
    CustomerDebtListResponse, CustomerDebtResponse,
    SupplierDebtListResponse, SupplierDebtResponse,
    DebtPaymentCreate, DebtPaymentResponse,
    ManualDebtCreate,
    CustomerDebtDetail, SupplierDebtDetail, DebtPaymentSimple,
)
from app.services.debt_service import (
    pay_customer_debt, pay_supplier_debt,
    cancel_debt_payment, cancel_manual_debt, partner_net_balances,
    partner_debt_summary,
)
from app.utils.deps import get_current_user, require_admin
from app.utils.enums import DebtType
from app.models.partner import Partner

router = APIRouter(prefix="/api/debts", tags=["Debts"])


# ── Customer Debts ──────────────────────────────────────────────────────────

@router.get("/customer", response_model=CustomerDebtListResponse)
def list_customer_debts(
    skip: int = 0,
    limit: int = 50,
    status: str | None = None,
    partner_id: int | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Mijozlar qarzdorligi ro'yxati. partner_id berilsa — faqat o'sha hamkorniki."""
    query = db.query(CustomerDebt).order_by(CustomerDebt.id.desc())
    if status:
        query = query.filter(CustomerDebt.status == status)
    if partner_id is not None:
        query = query.filter(CustomerDebt.customer_id == partner_id)
    total = query.count()
    items = query.offset(skip).limit(limit).all()
    return CustomerDebtListResponse(
        items=[CustomerDebtResponse.model_validate(d) for d in items],
        total=total,
    )


@router.get("/customer/{debt_id}", response_model=CustomerDebtResponse)
def get_customer_debt(
    debt_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    debt = db.query(CustomerDebt).filter(CustomerDebt.id == debt_id).first()
    if not debt:
        raise HTTPException(status_code=404, detail="Қарз топилмади")
    return CustomerDebtResponse.model_validate(debt)


@router.get("/customer/{debt_id}/detail")
def get_customer_debt_detail(
    debt_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Mijoz qarzi tafsilotlari — to'lovlar tarixi bilan."""
    debt = db.query(CustomerDebt).filter(CustomerDebt.id == debt_id).first()
    if not debt:
        raise HTTPException(status_code=404, detail="Қарз топилмади")
    payments = db.query(DebtPayment).filter(
        DebtPayment.debt_type == "customer_debt",
        DebtPayment.debt_id == debt_id,
        DebtPayment.status == "active",
    ).order_by(DebtPayment.date.desc(), DebtPayment.id.desc()).all()
    base = CustomerDebtResponse.model_validate(debt)
    return {
        **base.model_dump(),
        "payments": [
            {"id": p.id, "date": str(p.date), "amount": p.amount,
             "payment_type": p.payment_type, "note": p.note}
            for p in payments
        ]
    }


@router.post("/customer/{debt_id}/pay", response_model=DebtPaymentResponse, status_code=201)
def api_pay_customer_debt(
    debt_id: int,
    data: DebtPaymentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mijoz qarzini to'lash."""
    try:
        payment = pay_customer_debt(db, debt_id, data, user_id=current_user.id)
        return DebtPaymentResponse.model_validate(payment)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/customer/manual", response_model=CustomerDebtResponse, status_code=201)
def api_create_manual_customer_debt(
    data: ManualDebtCreate,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Eski mijoz qarzini qo'shish."""
    if data.partner_id:
        partner = db.query(Partner).filter(
            Partner.id == data.partner_id, 
            Partner.type.in_(["customer", "both"])
        ).first()
        if not partner:
            raise HTTPException(status_code=404, detail="Мижоз топилмади")
    else:
        if not data.partner_name:
            raise HTTPException(status_code=400, detail="Мижоз номи ёки ID'сини киритиш мажбурий")
        partner = Partner(
            name=data.partner_name,
            phone=data.partner_phone,
            type="customer",
        )
        db.add(partner)
        db.flush()

    debt = CustomerDebt(
        customer_id=partner.id,
        sale_id=None,
        original_amount=data.total_amount,
        remaining_amount=data.total_amount,
        paid_amount=0.0,
        status="active",
        is_manual=True,
        manual_date=data.date,
        manual_product_name=data.product_name,
        manual_quantity_liters=data.quantity_liters,
        manual_price_per_liter=data.price_per_liter,
        manual_note=data.note
    )
    db.add(debt)
    db.commit()
    db.refresh(debt)
    return CustomerDebtResponse.model_validate(debt)


# ── Supplier Debts ──────────────────────────────────────────────────────────

@router.get("/supplier", response_model=SupplierDebtListResponse)
def list_supplier_debts(
    skip: int = 0,
    limit: int = 50,
    status: str | None = None,
    partner_id: int | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Yetkazib beruvchilarga qarzlar ro'yxati. partner_id berilsa — faqat o'shaniki."""
    query = db.query(SupplierDebt).order_by(SupplierDebt.id.desc())
    if status:
        query = query.filter(SupplierDebt.status == status)
    if partner_id is not None:
        query = query.filter(SupplierDebt.supplier_id == partner_id)
    total = query.count()
    items = query.offset(skip).limit(limit).all()
    return SupplierDebtListResponse(
        items=[SupplierDebtResponse.model_validate(d) for d in items],
        total=total,
    )


@router.get("/supplier/{debt_id}", response_model=SupplierDebtResponse)
def get_supplier_debt(
    debt_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    debt = db.query(SupplierDebt).filter(SupplierDebt.id == debt_id).first()
    if not debt:
        raise HTTPException(status_code=404, detail="Қарз топилмади")
    return SupplierDebtResponse.model_validate(debt)


@router.get("/supplier/{debt_id}/detail")
def get_supplier_debt_detail(
    debt_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Yetkazib beruvchi qarzi tafsilotlari — to'lovlar tarixi bilan."""
    debt = db.query(SupplierDebt).filter(SupplierDebt.id == debt_id).first()
    if not debt:
        raise HTTPException(status_code=404, detail="Қарз топилмади")
    payments = db.query(DebtPayment).filter(
        DebtPayment.debt_type == "supplier_debt",
        DebtPayment.debt_id == debt_id,
        DebtPayment.status == "active",
    ).order_by(DebtPayment.date.desc(), DebtPayment.id.desc()).all()
    base = SupplierDebtResponse.model_validate(debt)
    return {
        **base.model_dump(),
        "payments": [
            {"id": p.id, "date": str(p.date), "amount": p.amount,
             "payment_type": p.payment_type, "note": p.note}
            for p in payments
        ]
    }


@router.post("/supplier/{debt_id}/pay", response_model=DebtPaymentResponse, status_code=201)
def api_pay_supplier_debt(
    debt_id: int,
    data: DebtPaymentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Yetkazib beruvchi qarzini to'lash."""
    try:
        payment = pay_supplier_debt(db, debt_id, data, user_id=current_user.id)
        return DebtPaymentResponse.model_validate(payment)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/supplier/manual", response_model=SupplierDebtResponse, status_code=201)
def api_create_manual_supplier_debt(
    data: ManualDebtCreate,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Eski yetkazib beruvchi qarzini qo'shish."""
    if data.partner_id:
        partner = db.query(Partner).filter(
            Partner.id == data.partner_id, 
            Partner.type.in_(["supplier", "both"])
        ).first()
        if not partner:
            raise HTTPException(status_code=404, detail="Етказиб берувчи топилмади")
    else:
        if not data.partner_name:
            raise HTTPException(status_code=400, detail="Етказиб берувчи номи ёки ID'сини киритиш мажбурий")
        partner = Partner(
            name=data.partner_name,
            phone=data.partner_phone,
            type="supplier",
        )
        db.add(partner)
        db.flush()

    debt = SupplierDebt(
        supplier_id=partner.id,
        purchase_id=None,
        original_amount=data.total_amount,
        remaining_amount=data.total_amount,
        paid_amount=0.0,
        status="active",
        is_manual=True,
        manual_date=data.date,
        manual_product_name=data.product_name,
        manual_quantity_liters=data.quantity_liters,
        manual_price_per_liter=data.price_per_liter,
        manual_note=data.note
    )
    db.add(debt)
    db.commit()
    db.refresh(debt)
    return SupplierDebtResponse.model_validate(debt)

# ── Bekor qilish va o'zaro hisob-kitob ──────────────────────────────────────

@router.patch("/payments/{payment_id}/cancel", response_model=DebtPaymentResponse)
def api_cancel_debt_payment(
    payment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Qarz to'lovini bekor qilish — hammasi oldingi holatiga qaytadi."""
    try:
        payment = cancel_debt_payment(db, payment_id, user_id=current_user.id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return DebtPaymentResponse.model_validate(payment)


@router.patch("/customer/{debt_id}/cancel", response_model=CustomerDebtResponse)
def api_cancel_customer_debt(
    debt_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Qo'lda kiritilgan mijoz qarzini bekor qilish."""
    try:
        debt = cancel_manual_debt(
            db, DebtType.CUSTOMER_DEBT.value, debt_id, user_id=current_user.id
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return CustomerDebtResponse.model_validate(debt)


@router.patch("/supplier/{debt_id}/cancel", response_model=SupplierDebtResponse)
def api_cancel_supplier_debt(
    debt_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Qo'lda kiritilgan yetkazib beruvchi qarzini bekor qilish."""
    try:
        debt = cancel_manual_debt(
            db, DebtType.SUPPLIER_DEBT.value, debt_id, user_id=current_user.id
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return SupplierDebtResponse.model_validate(debt)


@router.get("/net")
def list_partner_net_balances(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """O'zaro hisob-kitob: har bir hamkor bo'yicha qarzlar ayirmasi."""
    items = partner_net_balances(db)
    mutual = [i for i in items if i["mutual"]]
    return {
        "items": items,
        "total": len(items),
        "mutual_count": len(mutual),
        "they_owe_us_total": sum(i["they_owe_us"] for i in items),
        "we_owe_them_total": sum(i["we_owe_them"] for i in items),
    }


# Ro'yxat hamkorlar bo'yicha. Yo'l /by-partner/... — "/customer/{debt_id}" bilan
# to'qnashmasligi uchun (u yerda debt_id int, "by-partner" 422 berardi).

@router.get("/by-partner/customer")
def customer_debts_by_partner(
    status: str | None = "active",
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Mijozlar qarzi — har bir hamkor bitta qator."""
    items = partner_debt_summary(db, DebtType.CUSTOMER_DEBT.value, status)
    return {
        "items": items,
        "total": len(items),
        "total_remaining": sum(i["remaining_amount"] for i in items),
        "total_debts": sum(i["debts_count"] for i in items),
    }


@router.get("/by-partner/supplier")
def supplier_debts_by_partner(
    status: str | None = "active",
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Yetkazib beruvchilarga qarz — har bir hamkor bitta qator."""
    items = partner_debt_summary(db, DebtType.SUPPLIER_DEBT.value, status)
    return {
        "items": items,
        "total": len(items),
        "total_remaining": sum(i["remaining_amount"] for i in items),
        "total_debts": sum(i["debts_count"] for i in items),
    }

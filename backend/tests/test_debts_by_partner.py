"""Qarzdorlar ro'yxati hamkorlar bo'yicha, takrorlanmasdan.

Mijoz talabi (18.12.2026): ro'yxatda bitta kontragent bir necha marta
takrorlanadi (har sotuv alohida qator). Kerak: har bir hamkor bitta marta,
ichiga kirganda — o'sha hamkorning qarzlari.
"""
from datetime import date

TODAY = str(date.today())


def _partner(client, h, name, ptype="both"):
    return client.post("/api/partners", json={"name": name, "type": ptype},
                       headers=h).json()["id"]


def _manual_customer_debt(client, h, partner, amount):
    r = client.post("/api/debts/customer/manual",
                    json={"partner_id": partner, "total_amount": amount, "date": TODAY},
                    headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def test_each_partner_appears_once_with_totals(client, admin_headers):
    h = admin_headers
    metan = _partner(client, h, "метангаз истикбол")
    ssb = _partner(client, h, "ССБ")
    # метангаз — уч марта қарзга тушган
    _manual_customer_debt(client, h, metan, 230_202_000)
    _manual_customer_debt(client, h, metan, 74_970_000)
    _manual_customer_debt(client, h, metan, 256_492_500)
    _manual_customer_debt(client, h, ssb, 117_601_400)

    data = client.get("/api/debts/by-partner/customer", headers=h).json()
    # tekis ro'yxatda 4 qator, hamkorlar bo'yicha — 2
    assert client.get("/api/debts/customer", headers=h).json()["total"] == 4
    assert data["total"] == 2
    names = [i["partner_name"] for i in data["items"]]
    assert len(names) == len(set(names)), f"takrorlanish bor: {names}"

    row = next(i for i in data["items"] if i["partner_id"] == metan)
    assert row["debts_count"] == 3
    assert row["remaining_amount"] == 230_202_000 + 74_970_000 + 256_492_500
    assert data["total_remaining"] == row["remaining_amount"] + 117_601_400
    assert data["total_debts"] == 4


def test_biggest_debtor_comes_first(client, admin_headers):
    h = admin_headers
    small = _partner(client, h, "кичик")
    big = _partner(client, h, "катта")
    _manual_customer_debt(client, h, small, 1_000_000)
    _manual_customer_debt(client, h, big, 9_000_000)
    items = client.get("/api/debts/by-partner/customer", headers=h).json()["items"]
    assert [i["partner_id"] for i in items] == [big, small]


def test_drilling_into_a_partner_shows_only_their_debts(client, admin_headers):
    h = admin_headers
    a = _partner(client, h, "хилола ойл")
    b = _partner(client, h, "универсал мега")
    d1 = _manual_customer_debt(client, h, a, 112_837_500)
    d2 = _manual_customer_debt(client, h, a, 128_380_000)
    _manual_customer_debt(client, h, b, 135_000_000)

    inside = client.get("/api/debts/customer", params={"partner_id": a}, headers=h).json()
    assert inside["total"] == 2
    assert {i["id"] for i in inside["items"]} == {d1["id"], d2["id"]}
    assert all(i["customer_id"] == a for i in inside["items"])


def test_partial_payment_is_reflected_in_the_group(client, admin_headers):
    h = admin_headers
    p = _partner(client, h, "хилола ойл")
    debt = _manual_customer_debt(client, h, p, 128_380_000)
    client.post(f"/api/debts/customer/{debt['id']}/pay",
                json={"date": TODAY, "amount": 110_000_000, "payment_type": "cash"},
                headers=h)
    row = next(i for i in client.get("/api/debts/by-partner/customer", headers=h).json()["items"]
               if i["partner_id"] == p)
    assert row["paid_amount"] == 110_000_000
    assert row["remaining_amount"] == 18_380_000
    assert row["last_payment_date"] == TODAY


def test_closed_debts_drop_out_of_the_active_list(client, admin_headers):
    h = admin_headers
    p = _partner(client, h, "тўлаган")
    debt = _manual_customer_debt(client, h, p, 500_000)
    client.post(f"/api/debts/customer/{debt['id']}/pay",
                json={"date": TODAY, "amount": 500_000, "payment_type": "cash"}, headers=h)

    active = client.get("/api/debts/by-partner/customer", headers=h).json()
    assert all(i["partner_id"] != p for i in active["items"])
    # "barchasi" da ko'rinadi
    every = client.get("/api/debts/by-partner/customer",
                       params={"status": "all"}, headers=h).json()
    row = next(i for i in every["items"] if i["partner_id"] == p)
    assert row["remaining_amount"] == 0 and row["paid_amount"] == 500_000


def test_supplier_side_groups_the_same_way(client, admin_headers):
    h = admin_headers
    sup = _partner(client, h, "етказиб берувчи", "supplier")
    for amount in (10_000_000, 5_000_000):
        client.post("/api/debts/supplier/manual",
                    json={"partner_id": sup, "total_amount": amount, "date": TODAY},
                    headers=h)
    data = client.get("/api/debts/by-partner/supplier", headers=h).json()
    assert data["total"] == 1
    assert data["items"][0]["debts_count"] == 2
    assert data["items"][0]["remaining_amount"] == 15_000_000
    inside = client.get("/api/debts/supplier", params={"partner_id": sup}, headers=h).json()
    assert inside["total"] == 2


def test_empty_when_nobody_owes(client, admin_headers):
    data = client.get("/api/debts/by-partner/customer", headers=admin_headers).json()
    assert data["items"] == [] and data["total_remaining"] == 0


def test_summary_reports_the_oldest_debt_date(client, admin_headers):
    """Ro'yxatda "qarz necha kun turibdi" ko'rsatish uchun eng eski sana kerak."""
    h = admin_headers
    p = _partner(client, h, "эски қарздор")
    for day in ("2026-03-01", "2026-09-15", TODAY):
        r = client.post("/api/debts/customer/manual",
                        json={"partner_id": p, "total_amount": 1_000_000, "date": day},
                        headers=h)
        assert r.status_code == 201, r.text
    row = next(i for i in client.get("/api/debts/by-partner/customer", headers=h).json()["items"]
               if i["partner_id"] == p)
    assert row["oldest_debt_date"] == "2026-03-01"


def test_oldest_date_is_null_when_nothing_to_show(client, admin_headers):
    h = admin_headers
    p = _partner(client, h, "янги")
    _manual_customer_debt(client, h, p, 100_000)
    row = next(i for i in client.get("/api/debts/by-partner/customer", headers=h).json()["items"]
               if i["partner_id"] == p)
    assert row["oldest_debt_date"] == TODAY

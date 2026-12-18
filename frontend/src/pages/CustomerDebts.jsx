/**
 * CustomerDebts — mijozlar qarzdorligi sahifasi.
 */
import { useState, useEffect } from 'react';
import { Eye } from 'lucide-react';
import client from '../api/client';
import { downloadExcel } from '../utils/excelDownload';
import MutualSettlements from '../components/MutualSettlements';
import { useAuth } from '../context/AuthContext';
import { parseMoneyInput, formatMoneyInput } from '../utils/formatters';

const formatMoney = (n) =>
    new Intl.NumberFormat('uz-UZ').format(Math.round(n)) + ' сўм';

const formatDate = (d) => (d ? new Date(d).toLocaleDateString('ru-RU') : '—');

export default function CustomerDebts() {
    const { isAdmin } = useAuth();
    const [refreshKey, setRefreshKey] = useState(0);
    const [debts, setDebts] = useState([]);           // ochilgan hamkorning qarzlari
    const [groups, setGroups] = useState([]);          // hamkorlar bo'yicha ro'yxat
    const [groupsSummary, setGroupsSummary] = useState({ total: 0, total_remaining: 0, total_debts: 0 });
    const [openPartner, setOpenPartner] = useState(null);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [statusFilter, setStatusFilter] = useState('active');
    const [payModal, setPayModal] = useState(null); // debt object
    const [payForm, setPayForm] = useState({ amount: '', payment_type: 'cash', date: new Date().toISOString().slice(0, 10), note: '' });
    const [payError, setPayError] = useState('');
    const [payLoading, setPayLoading] = useState(false);

    const [partners, setPartners] = useState([]);
    const [manualModal, setManualModal] = useState(false);
    const [manualForm, setManualForm] = useState({
        partner_id: '',
        partner_name: '',
        partner_phone: '',
        product_name: '',
        quantity_liters: '',
        price_per_liter: '',
        total_amount: '',
        date: new Date().toISOString().slice(0, 10),
        note: ''
    });
    const [manualError, setManualError] = useState('');
    const [manualLoading, setManualLoading] = useState(false);

    const [detailModal, setDetailModal] = useState(null); // enriched debt object
    const [detailLoading, setDetailLoading] = useState(false);

    async function openDetail(debt) {
        setDetailLoading(true);
        setDetailModal({ ...debt, payments: [] }); // show modal immediately with basic data
        try {
            const res = await client.get(`/debts/customer/${debt.id}/detail`);
            setDetailModal(res.data);
        } catch (e) {
            console.error(e);
        } finally {
            setDetailLoading(false);
        }
    }

    async function cancelPayment(paymentId) {
        if (!window.confirm('Бу тўловни бекор қилмоқчимисиз? Қарз ва баланс олдинги ҳолатига қайтади.')) return;
        try {
            await client.patch(`/debts/payments/${paymentId}/cancel`);
            const res = await client.get(`/debts/customer/${detailModal.id}/detail`);
            setDetailModal(res.data);
            refreshAll();
            setRefreshKey((k) => k + 1);
        } catch (e) {
            alert(e.response?.data?.detail || 'Тўловни бекор қилиб бўлмади');
        }
    }

    useEffect(() => {
        fetchGroups();
        fetchPartners();
        if (openPartner) fetchDebts(openPartner.partner_id);
    }, [statusFilter]);

    async function fetchPartners() {
        try {
            const res = await client.get('/partners', { params: { partner_type: 'customer', active_only: true } });
            setPartners(res.data.items || []);
        } catch (e) {
            console.error(e);
        }
    }

    // Ro'yxat hamkorlar bo'yicha: bitta kontragent bitta qator.
    async function fetchGroups() {
        setLoading(true);
        try {
            const res = await client.get('/debts/by-partner/customer',
                { params: { status: statusFilter } });
            const items = res.data.items || [];
            setGroups(items);
            setGroupsSummary(res.data);
            setTotal(res.data.total_debts || 0);
            return items;
        } catch {
            setGroups([]);
            setGroupsSummary({ total: 0, total_remaining: 0, total_debts: 0 });
            return [];
        } finally {
            setLoading(false);
        }
    }

    // Ichiga kirish: faqat shu hamkorning qarzlari.
    async function fetchDebts(partnerId = openPartner?.partner_id) {
        if (!partnerId) return;
        try {
            const params = { limit: 200, partner_id: partnerId };
            if (statusFilter !== 'all') params.status = statusFilter;
            const res = await client.get(`/debts/customer`, { params });
            setDebts(res.data.items);
        } catch {
            setDebts([]);
        }
    }

    async function refreshAll() {
        const items = await fetchGroups();
        if (openPartner) {
            // To'lovdan keyin ochiq oynaning sarlavhasi ham yangilansin:
            // qarzlar soni va summalar eskisicha qolib ketmasin.
            const fresh = items.find((g) => g.partner_id === openPartner.partner_id);
            setOpenPartner(fresh || { ...openPartner, debts_count: 0, paid_amount: 0, remaining_amount: 0 });
            await fetchDebts(openPartner.partner_id);
        }
    }

    async function openPartnerDebts(row) {
        setOpenPartner(row);
        setDebts([]);
        await fetchDebts(row.partner_id);
    }

    function openPay(debt) {
        setPayModal(debt);
        setPayForm({
            amount: debt.remaining_amount.toFixed(0),
            payment_type: 'cash',
            date: new Date().toISOString().slice(0, 10),
            note: '',
        });
        setPayError('');
    }

    async function submitPay() {
        setPayLoading(true);
        setPayError('');
        try {
            await client.post(
                `/debts/customer/${payModal.id}/pay`,
                { ...payForm, amount: parseMoneyInput(payForm.amount) }
            );
            setPayModal(null);
            refreshAll();
        } catch (e) {
            setPayError(e.response?.data?.detail || 'Хато юз берди');
        } finally {
            setPayLoading(false);
        }
    }

    async function submitManualDebt() {
        setManualLoading(true);
        setManualError('');

        // Frontend validation
        const partnerId = manualForm.partner_id ? parseInt(manualForm.partner_id) : null;
        if (!partnerId && !manualForm.partner_name?.trim()) {
            setManualError('Мижоз танланмаган ёки исми киритилмаган');
            setManualLoading(false);
            return;
        }
        const totalAmount = parseMoneyInput(manualForm.total_amount);
        if (!totalAmount || totalAmount <= 0) {
            setManualError('Жами қарз суммаси 0 дан катта бўлиши керак');
            setManualLoading(false);
            return;
        }

        try {
            const payload = {
                partner_id: partnerId,
                partner_name: partnerId ? null : manualForm.partner_name.trim(),
                partner_phone: partnerId ? null : (manualForm.partner_phone?.trim() || null),
                product_name: manualForm.product_name || null,
                quantity_liters: manualForm.quantity_liters ? parseMoneyInput(manualForm.quantity_liters) : null,
                price_per_liter: manualForm.price_per_liter ? parseMoneyInput(manualForm.price_per_liter) : null,
                total_amount: totalAmount,
                date: manualForm.date,
                note: manualForm.note || null
            };
            console.log('[CustomerDebts] Manual debt payload:', JSON.stringify(payload));
            await client.post('/debts/customer/manual', payload);
            setManualModal(false);
            setManualForm({
                partner_id: '', partner_name: '', partner_phone: '',
                product_name: '', quantity_liters: '', price_per_liter: '',
                total_amount: '', date: new Date().toISOString().slice(0, 10), note: ''
            });
            refreshAll();
            fetchPartners();
        } catch (e) {
            setManualError(e.response?.data?.detail || 'Сақлашда хатолик юз берди');
        } finally {
            setManualLoading(false);
        }
    }

    // Auto-calculate total if liters and price are typed
    useEffect(() => {
        if (manualForm.quantity_liters && manualForm.price_per_liter) {
            const qty = parseMoneyInput(manualForm.quantity_liters) || 0;
            const prc = parseMoneyInput(manualForm.price_per_liter) || 0;
            if (qty > 0 && prc > 0) {
                setManualForm(prev => ({ ...prev, total_amount: formatMoneyInput((qty * prc).toFixed(0)) }));
            }
        }
    }, [manualForm.quantity_liters, manualForm.price_per_liter]);

    const totalRemaining = groupsSummary.total_remaining || 0;

    return (
        <div className="page">
            <div className="page-header">
                <h1 className="page-title">Мижозлар қарздорлиги</h1>
                <div className="action-buttons">
                    <button
                        className="btn btn-secondary"
                        onClick={() => downloadExcel(
                            'customer-debts',
                            { status: statusFilter !== 'all' ? statusFilter : '' },
                            'natural_oil_customer_debts.xlsx'
                        )}
                    >
                        ⬇ Excel
                    </button>
                    <button
                        className="write-action btn btn-primary"
                        onClick={() => {
                            setManualModal(true);
                            setManualError('');
                        }}
                    >
                        + Ўзида бор қарзни қўшиш
                    </button>
                </div>
            </div>

            <MutualSettlements refreshKey={refreshKey} />

            {/* Summary */}
            <div className="kpi-grid">
                <div className="kpi">
                    <div className="kpi-label">Жами қарзлар</div>
                    <div className="kpi-value">{groupsSummary.total || 0} та контрагент</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{total} та қарз</div>
                </div>
                <div className="kpi kpi--hero">
                    <div className="kpi-label">Жами қолган қарз</div>
                    <div className="kpi-value">{formatMoney(totalRemaining)}</div>
                </div>
            </div>

            {/* Filter */}
            <div className="card" style={{ marginBottom: '1rem', padding: '1rem', display: 'flex', gap: '0.5rem' }}>
                {['active', 'closed', 'all'].map((s) => (
                    <button
                        key={s}
                        onClick={() => setStatusFilter(s)}
                        className={`btn ${statusFilter === s ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ fontSize: '0.85rem' }}
                    >
                        {s === 'active' ? 'Фаол' : s === 'closed' ? 'Ёпилган' : 'Барчаси'}
                    </button>
                ))}
            </div>

            {/* Ro'yxat hamkorlar bo'yicha — bitta kontragent bitta qator */}
            <div className="card">
                {loading ? (
                    <p className="empty-message">Юкланмоқда...</p>
                ) : groups.length === 0 ? (
                    <p className="empty-message">Қарзлар йўқ</p>
                ) : (
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Мижоз</th>
                                <th>Қарзлар сони</th>
                                <th>Дастлабки</th>
                                <th>Тўланган</th>
                                <th>Қолган</th>
                                <th>Охирги тўлов</th>
                                <th>Амал</th>
                            </tr>
                        </thead>
                        <tbody>
                            {groups.map((g) => (
                                <tr
                                    key={g.partner_id}
                                    style={{ cursor: 'pointer' }}
                                    onClick={() => openPartnerDebts(g)}
                                >
                                    <td>
                                        <strong>{g.partner_name}</strong>
                                        {g.partner_phone && (
                                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{g.partner_phone}</div>
                                        )}
                                    </td>
                                    <td>{g.debts_count} та</td>
                                    <td>{formatMoney(g.original_amount)}</td>
                                    <td style={{ color: 'var(--success)' }}>{formatMoney(g.paid_amount)}</td>
                                    <td style={{ color: 'var(--success)', fontWeight: 700 }}>{formatMoney(g.remaining_amount)}</td>
                                    <td>{formatDate(g.last_payment_date)}</td>
                                    <td>
                                        <button
                                            className="btn btn-secondary"
                                            style={{ fontSize: '0.8rem', padding: '4px 10px' }}
                                            onClick={(e) => { e.stopPropagation(); openPartnerDebts(g); }}
                                        >
                                            Қарзларини кўриш
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            {/* Ichkarisi: tanlangan hamkorning qarzlari */}
            {openPartner && (
                <div className="modal-overlay" onClick={() => setOpenPartner(null)}>
                    <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '1100px' }}>
                        <div className="modal-header">
                            <h2>{openPartner.partner_name} — қарзлари</h2>
                            <button className="modal-close" onClick={() => setOpenPartner(null)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                                <div><span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Қарзлар: </span><strong>{openPartner.debts_count} та</strong></div>
                                <div><span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Тўланган: </span><strong style={{ color: 'var(--success)' }}>{formatMoney(openPartner.paid_amount)}</strong></div>
                                <div><span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Қолган: </span><strong>{formatMoney(openPartner.remaining_amount)}</strong></div>
                            </div>
                            {debts.length === 0 ? (
                                <p className="empty-message">Юкланмоқда...</p>
                            ) : (
                                <div className="table-wrapper">
                                    <table className="data-table">
                                        <thead>
                                            <tr>
                                                <th>Сотув # / Қарз тури</th>
                                                <th>Дастлабки</th>
                                                <th>Тўланган</th>
                                                <th>Қолган</th>
                                                <th>Ҳолат</th>
                                                <th>Охирги тўлов</th>
                                                <th>Амал</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                            {debts.map((d) => (
                                <tr key={d.id}>
                                    <td>
                                        {d.is_manual ? (
                                            <span style={{ fontSize: '0.8rem', padding: '2px 6px', background: '#e0e7ff', color: '#3730a3', borderRadius: 4 }}>
                                                Эски қарз
                                            </span>
                                        ) : (
                                            `#${d.sale_id}`
                                        )}
                                    </td>
                                    <td>{formatMoney(d.original_amount)}</td>
                                    <td style={{ color: 'var(--success)' }}>{formatMoney(d.paid_amount)}</td>
                                    <td style={{ color: 'var(--success)', fontWeight: 600 }}>{formatMoney(d.remaining_amount)}</td>
                                    <td>
                                        <span style={{
                                            padding: '2px 8px',
                                            borderRadius: 4,
                                            fontSize: '0.8rem',
                                            background: d.status === 'active' ? 'var(--danger)' : 'var(--success)',
                                            color: '#fff',
                                        }}>
                                            {d.status === 'active' ? 'Фаол' : 'Ёпилган'}
                                        </span>
                                    </td>
                                    <td>{formatDate(d.last_payment_date)}</td>
                                    <td style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                                        {d.status === 'active' && (
                                            <button className="write-action btn btn-primary" style={{ fontSize: '0.8rem', padding: '4px 10px' }} onClick={() => openPay(d)}>
                                                Тўлаш
                                            </button>
                                        )}
                                        <button
                                            className="row-action-btn"
                                            onClick={() => openDetail(d)}
                                            title="Тафсилот"
                                        >
                                            <Eye size={15} strokeWidth={2.2} />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-secondary" onClick={() => setOpenPartner(null)}>Ёпиш</button>
                        </div>
                    </div>
                </div>
            )}


            {/* Manual Debt Modal */}
            {manualModal && (
                <div className="modal-overlay" onClick={() => setManualModal(false)}>
                    <div className="modal" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Ўзида бор қарзни қўшиш (Мижоз)</h2>
                            <button className="modal-close" onClick={() => setManualModal(false)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
                                Бу қарз фақат эски қарзни рўйхатга олиш учун. Омбор, сотув ёки балансга таъсир қилмайди.
                            </p>
                            
                            <div className="form-group">
                                <label>Мижоз танлаш (ёки янги киритинг)</label>
                                <select 
                                    className="form-control" 
                                    value={manualForm.partner_id} 
                                    onChange={(e) => setManualForm({ ...manualForm, partner_id: e.target.value })}
                                >
                                    <option value="">-- Янги мижоз киритиш --</option>
                                    {partners.map(p => (
                                        <option key={p.id} value={p.id}>{p.name} ({p.phone || 'Тел рақамсиз'})</option>
                                    ))}
                                </select>
                            </div>

                            {!manualForm.partner_id && (
                                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
                                    <div style={{ flex: 1 }}>
                                        <label>Мижоз исми</label>
                                        <input type="text" className="form-control" value={manualForm.partner_name} onChange={(e) => setManualForm({...manualForm, partner_name: e.target.value})} />
                                    </div>
                                    <div style={{ flex: 1 }}>
                                        <label>Телефон</label>
                                        <input type="text" className="form-control" value={manualForm.partner_phone} onChange={(e) => setManualForm({...manualForm, partner_phone: e.target.value})} />
                                    </div>
                                </div>
                            )}

                            <div className="form-group">
                                <label>Ёқилғи номи (ихтиёрий)</label>
                                <input type="text" className="form-control" value={manualForm.product_name} onChange={(e) => setManualForm({...manualForm, product_name: e.target.value})} />
                            </div>

                            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
                                <div style={{ flex: 1 }}>
                                    <label>Ҳажми (литр)</label>
                                    <input type="text" className="form-control" value={manualForm.quantity_liters} onChange={(e) => setManualForm({...manualForm, quantity_liters: formatMoneyInput(e.target.value)})} />
                                </div>
                                <div style={{ flex: 1 }}>
                                    <label>Литр нархи</label>
                                    <input type="text" className="form-control" value={manualForm.price_per_liter} onChange={(e) => setManualForm({...manualForm, price_per_liter: formatMoneyInput(e.target.value)})} />
                                </div>
                            </div>

                            <div className="form-group">
                                <label>Жами қарз суммаси *</label>
                                <input type="text" className="form-control" required value={manualForm.total_amount} onChange={(e) => setManualForm({...manualForm, total_amount: formatMoneyInput(e.target.value)})} />
                            </div>

                            <div className="form-group">
                                <label>Сана</label>
                                <input type="date" className="form-control" value={manualForm.date} onChange={(e) => setManualForm({...manualForm, date: e.target.value})} />
                            </div>

                            <div className="form-group">
                                <label>Изоҳ</label>
                                <input type="text" className="form-control" value={manualForm.note} onChange={(e) => setManualForm({...manualForm, note: e.target.value})} />
                            </div>

                            {manualError && <p style={{ color: 'var(--danger)', marginTop: '0.5rem' }}>{manualError}</p>}
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-secondary" onClick={() => setManualModal(false)}>Бекор қилиш</button>
                            <button className="btn btn-primary" onClick={submitManualDebt} disabled={manualLoading}>
                                {manualLoading ? 'Сақланмоқда...' : 'Сақлаш'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Pay Modal */}
            {payModal && (
                <div className="modal-overlay" onClick={() => setPayModal(null)}>
                    <div className="modal" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Қарз тўлаш — {payModal.customer?.name}</h2>
                            <button className="modal-close" onClick={() => setPayModal(null)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <p style={{ marginBottom: '1rem', color: 'var(--text-secondary)' }}>
                                Қолган қарз: <strong style={{ color: 'var(--danger)' }}>{formatMoney(payModal.remaining_amount)}</strong>
                            </p>
                            <div className="form-group">
                                <label>Сумма (сўм)</label>
                                <input
                                    type="text"
                                    className="form-control"
                                    value={payForm.amount}
                                    onChange={(e) => setPayForm({ ...payForm, amount: formatMoneyInput(e.target.value) })}
                                />
                            </div>
                            <div className="form-group">
                                <label>Тўлов тури</label>
                                <select className="form-control" value={payForm.payment_type} onChange={(e) => setPayForm({ ...payForm, payment_type: e.target.value })}>
                                    <option value="cash">Нақд</option>
                                    <option value="bank_transfer">Перечисления</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label>Сана</label>
                                <input type="date" className="form-control" value={payForm.date} onChange={(e) => setPayForm({ ...payForm, date: e.target.value })} />
                            </div>
                            <div className="form-group">
                                <label>Изоҳ (ихтиёрий)</label>
                                <input type="text" className="form-control" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} />
                            </div>
                            {payError && <p style={{ color: 'var(--danger)', marginTop: '0.5rem' }}>{payError}</p>}
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-secondary" onClick={() => setPayModal(null)}>Бекор қилиш</button>
                            <button className="btn btn-primary" onClick={submitPay} disabled={payLoading}>
                                {payLoading ? 'Сақланмоқда...' : 'Тўлаш'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Debt Detail Modal */}
            {detailModal && (
                <div className="modal-overlay" onClick={() => setDetailModal(null)}>
                    <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '560px' }}>
                        <div className="modal-header">
                            <h2>Мижоз қарзи тафсилотлари</h2>
                            <button className="modal-close" onClick={() => setDetailModal(null)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <div style={{ marginBottom: '1.25rem' }}>
                                <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>Асосий маълумотлар</div>
                                <DetailRow label="Қарз тури" value={
                                    detailModal.is_manual ? '🏷 Eski qarz (qo\'lda kiritilgan)'
                                    : detailModal.sale_id ? `🛒 Sotuvdan qarz — #${detailModal.sale_id}`
                                    : 'Qarz'
                                } />
                                <DetailRow label="Мижоз" value={detailModal.customer?.name || '—'} bold />
                                <DetailRow label="Телефон" value={detailModal.customer?.phone || '—'} />
                                {(detailModal.manual_product_name || detailModal.sale?.product?.name) && (
                                    <DetailRow label="Маҳсулот" value={detailModal.manual_product_name || detailModal.sale?.product?.name} />
                                )}
                                {(detailModal.manual_quantity_liters || detailModal.sale?.quantity_liters) && (
                                    <DetailRow label="Миқдор" value={`${Number(detailModal.manual_quantity_liters || detailModal.sale?.quantity_liters).toLocaleString('uz-UZ')} L`} />
                                )}
                                {(detailModal.manual_price_per_liter || detailModal.sale?.sale_price_per_liter) && (
                                    <DetailRow label="Литр нархи" value={formatMoney(detailModal.manual_price_per_liter || detailModal.sale?.sale_price_per_liter)} />
                                )}
                                <DetailRow label="Сана" value={formatDate(detailModal.manual_date || detailModal.sale?.date || detailModal.created_at)} />
                                {detailModal.manual_note && <DetailRow label="Изоҳ" value={detailModal.manual_note} />}
                            </div>

                            <div style={{ marginBottom: '1.25rem' }}>
                                <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>Молиявий ҳолат</div>
                                <DetailRow label="Дастлабки қарз" value={formatMoney(detailModal.original_amount)} />
                                <DetailRow label="Тўланган" value={formatMoney(detailModal.paid_amount)} valueColor="var(--success)" />
                                <DetailRow label="Қолган қарз" value={formatMoney(detailModal.remaining_amount)} valueColor="var(--success)" bold />
                                <DetailRow label="Ҳолат" value={
                                    detailModal.status === 'closed' ? '✅ Yopilgan'
                                    : detailModal.paid_amount > 0 ? '🕐 Qisman to\'langan'
                                    : '🔴 Faol'
                                } />
                            </div>

                            <div>
                                <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>Тўловлар тарихи</div>
                                {detailLoading ? (
                                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>Юкланмоқда...</p>
                                ) : !detailModal.payments || detailModal.payments.length === 0 ? (
                                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', fontStyle: 'italic' }}>Тўловлар ҳали мавжуд эмас</p>
                                ) : (
                                    <table className="data-table" style={{ fontSize: '0.85rem' }}>
                                        <thead><tr>
                                            <th>Сана</th>
                                            <th>Тўлов тури</th>
                                            <th className="text-right">Сумма</th>
                                            <th>Изоҳ</th>
                                            {isAdmin && <th></th>}
                                        </tr></thead>
                                        <tbody>
                                            {detailModal.payments.map(p => (
                                                <tr key={p.id}>
                                                    <td>{formatDate(p.date)}</td>
                                                    <td>{p.payment_type === 'cash' ? 'Нақд' : 'Перечисления'}</td>
                                                    <td className="text-right" style={{ color: 'var(--success)', fontWeight: 600 }}>{formatMoney(p.amount)}</td>
                                                    <td style={{ color: 'var(--text-secondary)' }}>{p.note || '—'}</td>
                                                    {isAdmin && (
                                                        <td className="text-right">
                                                            <button className="btn btn--danger-outline btn--sm" onClick={() => cancelPayment(p.id)}>
                                                                Бекор қилиш
                                                            </button>
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-secondary" onClick={() => setDetailModal(null)}>Ёпиш</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function DetailRow({ label, value, valueColor, bold }) {
    return (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', flexShrink: 0, marginRight: '1rem' }}>{label}</span>
            <span style={{ fontWeight: bold ? 700 : 500, fontSize: '0.88rem', color: valueColor || 'inherit', textAlign: 'right' }}>{value}</span>
        </div>
    );
}
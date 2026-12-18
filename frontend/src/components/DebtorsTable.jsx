/**
 * DebtorsTable — qarzdorlar ro'yxati hamkorlar bo'yicha.
 *
 * Ikkala sahifa ham shuni ishlatadi (mijozlar qarzi va bizning qarzlar),
 * shunda ko'rinish bir xil bo'ladi.
 *
 * Ranglar ma'noni bildiradi: to'langan — yashil, qolgan — qora va qalin.
 * Qolgan qarzni yashil ko'rsatish noto'g'ri edi: bu pul hali bizga kelmagan.
 */

const nf = new Intl.NumberFormat('uz-UZ');
const money = (n) => nf.format(Math.round(n || 0));

function daysSince(dateStr) {
    if (!dateStr) return null;
    const then = new Date(dateStr);
    if (Number.isNaN(then.getTime())) return null;
    const ms = Date.now() - then.getTime();
    return Math.max(0, Math.floor(ms / 86400000));
}

// Tizimda to'lov muddati yo'q, shuning uchun bu "kechikdi" emas, qarzning yoshi.
function AgeBadge({ date }) {
    const days = daysSince(date);
    if (days === null) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
    const kind = days >= 60 ? 'old' : days >= 30 ? 'warn' : 'fresh';
    return <span className={`debt-age debt-age--${kind}`}>{days} кун</span>;
}

export default function DebtorsTable({ rows, totalRemaining, onOpen, nameHeader = 'Мижоз' }) {
    return (
        <div className="table-wrapper">
            <table className="data-table">
                <thead>
                    <tr>
                        <th>{nameHeader}</th>
                        <th className="text-right">Қарзлар</th>
                        <th className="text-right">Дастлабки <span className="debt-unit">сўм</span></th>
                        <th className="text-right">Тўланган <span className="debt-unit">сўм</span></th>
                        <th className="text-right">Қолган <span className="debt-unit">сўм</span></th>
                        <th>Қарз ёши</th>
                        <th className="text-right">Охирги тўлов</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((g) => {
                        const paidPct = g.original_amount > 0
                            ? Math.min(100, Math.round((g.paid_amount / g.original_amount) * 100))
                            : 0;
                        const share = totalRemaining > 0
                            ? Math.round((g.remaining_amount / totalRemaining) * 100)
                            : 0;
                        return (
                            <tr key={g.partner_id} className="debt-row" onClick={() => onOpen(g)}>
                                <td>
                                    <div className="debt-partner-name">{g.partner_name}</div>
                                    {g.partner_phone && <div className="debt-partner-sub">{g.partner_phone}</div>}
                                    <div
                                        className="debt-progress"
                                        title={`${paidPct}% тўланган`}
                                        role="img"
                                        aria-label={`${paidPct}% тўланган`}
                                    >
                                        <span style={{ width: `${paidPct}%` }} />
                                    </div>
                                </td>
                                <td className="text-right debt-amount--muted">{g.debts_count}</td>
                                <td className="text-right debt-amount--muted">{money(g.original_amount)}</td>
                                <td className="text-right debt-amount--paid">{money(g.paid_amount)}</td>
                                <td className="text-right">
                                    <div className="debt-amount">{money(g.remaining_amount)}</div>
                                    {share >= 1 && (
                                        <div className={`debt-share${share >= 40 ? ' debt-share--heavy' : ''}`}>
                                            {share}% умумий қарздан
                                        </div>
                                    )}
                                </td>
                                <td><AgeBadge date={g.oldest_debt_date} /></td>
                                <td className="text-right debt-amount--muted">
                                    {g.last_payment_date
                                        ? new Date(g.last_payment_date).toLocaleDateString('ru-RU')
                                        : '—'}
                                </td>
                                <td className="text-right"><span className="debt-chevron">›</span></td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

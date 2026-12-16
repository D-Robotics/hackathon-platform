// Shared by the dashboard count and the paginated lending list. Legacy reservations use updatedAt.
// The event runs 48 hours, so a reservation nobody has collected after 6 hours is followed up.
// The web pages use the same window (services/web/src/lib/material.js RESERVATION_OVERDUE_HOURS).
exports.OVERDUE_HOURS = 6
exports.overdueReservation = (now = Date.now()) => {
    const before = new Date(now - exports.OVERDUE_HOURS * 3600 * 1000)
    return { state: 'reserved', $or: [{ reservedAt: { $lt: before } }, { reservedAt: null, updatedAt: { $lt: before } }] }
}

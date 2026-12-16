// The DDC workbench has separate scoring, files and administration APIs.
// Keep retired Junction routes closed for every method, including old tokens.
module.exports = (req, res) => res.status(404).json({ error: 'Not found' })

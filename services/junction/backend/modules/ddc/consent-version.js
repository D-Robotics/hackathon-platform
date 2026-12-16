const { fail } = require('./http')
const terms = require('../../../shared/registration-terms.json')

module.exports = function consentVersion(agreed, submitted) {
    if (agreed) {
        if (submitted == null || (typeof submitted === 'string' && !submitted.trim()))
            fail(400, '缺少 privacyConsentVersion。请读取当前个人信息保护协议（' + terms.version + '），经本人确认后携带该版本。', 'CONSENT_VERSION_REQUIRED')
        if (submitted !== terms.version) fail(400, '个人信息保护协议已更新，请刷新页面后重新确认')
    }
    return terms.version
}

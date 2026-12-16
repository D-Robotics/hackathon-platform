const assert = require('node:assert/strict')
const { validate, render } = require('../../modules/ddc/admission-template')
const check = link => validate('ddcAdmissionGroupLink', link)
for (const link of ['https://chat.example.org:8443/join?invite=demo', 'https://example.com', 'https://[2606:4700:4700::1111]/']) {
    assert.equal(check(link), link)
    assert.ok(render({ ddcAdmissionGroupLink: link }, '选手甲').includes(link))
}
for (const host of ['localhost', 'sub.localhost.', 'router.local', 'intranet', '10.1.1.1', '172.16.0.1',
    '192.168.0.1', '127.1', '0x7f000001', '169.254.169.254', '[::1]', '[fc00::1]', '[fe80::1]',
    '[::ffff:127.0.0.1]', 'user:pass@example.org', '@example.org', 'bad host.example.org']) {
    assert.throws(() => check('https://' + host + '/join'), { status: 400 })
}
assert.throws(() => check('http://example.org'), { status: 400 })
console.log('PASS community URL validation and admission rendering')

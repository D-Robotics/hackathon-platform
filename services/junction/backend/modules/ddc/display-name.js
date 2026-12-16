const {fail}=require('./http')
// The activity alias is separate from both the identity provider profile and registration name.
function displayName(profile, fallback = '', separator = ' ') {
    return (typeof profile?.ddcDisplayName === 'string' && profile.ddcDisplayName.trim()) || [profile?.lastName, profile?.firstName].filter(Boolean).join(separator) || fallback
}
async function save(db, user, name) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(name)) fail(400, '活动显示名称须为 1–80 个字符，不能包含换行')
    const result = await db.collection('userprofiles').findOneAndUpdate({userId:user}, {$set:{ddcDisplayName:name.trim()}}, {returnDocument:'after',includeResultMetadata:true})
    if (!result.value) fail(404, '账号资料不存在，请重新登录')
    return result.value
}
module.exports={displayName,save}

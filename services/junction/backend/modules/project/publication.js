// Only submitted content belongs in DDC's public gallery. Never serialize internal audit fields.
const fields=['name','summary','punchline','description','technologies','track','location','demo','video'];
exports.serialize=p=>{const out={_id:String(p._id),team:String(p.team),status:p.status};for(const f of fields)out[f]=p[f];if(p.source)out.source=p.source;return out};
exports.isDDC=async eventId=>{const event=await require('../event/model').findById(eventId).select('slug');return event?.slug===require('../../misc/ddc-event').ddcEventSlug()};

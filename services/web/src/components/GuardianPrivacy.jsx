import { useState } from 'react'
import { PolicyDialog } from './ConsentField'
import documents from '../registration-terms.json'
// The under-14 gate reads the same single privacy policy the signup form confirms.
export default function GuardianPrivacy() {
  const [open,setOpen]=useState(false),terms=documents.terms.privacyConsent
  return <><button type="button" className="link-btn guardian-privacy-link" onClick={()=>setOpen(true)}>查看个人信息保护说明</button>{open&&<PolicyDialog title={terms.title} markdown={terms.markdown} onClose={()=>setOpen(false)}/>}</>
}

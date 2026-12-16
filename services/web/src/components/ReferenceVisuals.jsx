  const paths = {
    arrow:'M4 12h16m-6-6 6 6-6 6',arrowleft:'M20 12H4m6-6-6 6 6 6',chevron:'m9 5 7 7-7 7',
    plus:'M12 5v14M5 12h14',minus:'M5 12h14',close:'m6 6 12 12M6 18 18 6',check:'m5 12 4 4L19 6',
    search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
    qr:'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM20 15v6h-5M12 3v2M12 9v4H3M9 12v3M12 18v3',
    bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    chart:'M3 3v18h18M6 15l5-5 4 3 6-8',
    team:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M14 3a4 4 0 0 1 0 8M22 21v-2a5 5 0 0 0-5-5M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    chip:'M6 6h12v12H6zM9 9h6v6H9zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4',
    box:'m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7 4l10 6',
    upload:'M12 16V3m-5 5 5-5 5 5M3 16v5h18v-5',
    download:'M12 3v13m-5-5 5 5 5-5M3 17v4h18v-4',
    file:'M14 2H4v20h16V8l-6-6zM14 2v6h6M8 12h8M8 16h6',
    trophy:'M8 3h8v7a4 4 0 0 1-8 0zM8 5H3v4a4 4 0 0 0 5 4M16 5h5v4a4 4 0 0 1-5 4M12 14v7M7 21h10',
    settings:'M9 3h6l1 4 4 1v8l-4 1-1 4H9l-1-4-4-1V8l4-1zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    scan:'M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5M3 12h18',
    clock:'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    link:'m10 13 4-4M8 16l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M14 8l2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0',
    logout:'M10 3H3v18h7M8 12h13m-5-5 5 5-5 5',
    filter:'M3 5h18M6 12h12M10 19h4',more:'M5 11v2M12 11v2M19 11v2',
    edit:'m16 3 5 5-13 13H3v-5zM13 6l5 5',
    eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    shield:'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6zM8 12l3 3 5-6',
    globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c-5 5-5 15 0 20 5-5 5-15 0-20',
    play:'m8 4 12 8-12 8z',warning:'m12 3 10 18H2zM12 9v5M12 17v1',
    checkcircle:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M7 12l3 3 7-7',
    external:'M14 3h7v7M21 3 10 14M10 3H3v18h18v-7',
    bookmark:'M5 3h14v19l-7-5-7 5z',send:'m22 2-7 20-4-9-9-4zM11 13 22 2',
    lock:'M6 10V7a6 6 0 0 1 12 0v3M4 10h16v12H4zM12 14v4',
    user:'M20 21v-2a8 8 0 0 0-16 0v2M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    calendar:'M3 5h18v17H3zM7 2v6M17 2v6M3 11h18',pin:'M19 9c0 6-7 13-7 13S5 15 5 9a7 7 0 1 1 14 0M14 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
    spark:'m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3z',
    robot:'M4 8h16v12H4zM12 8V3M9 3h6M8 12v2M16 12v2M9 17h6M1 11v6M23 11v6',
    menu:'M3 6h18M3 12h18M3 18h18',chevrondown:'m6 9 6 6 6-6',refresh:'M20 7V2l-3 3a9 9 0 1 0 4 9M20 7h-5'
  };
  function art(type='board') {
    let content;
    if(type==='camera'||type==='sensor') content=`<rect x="66" y="61" width="170" height="86" rx="15" fill="#252b2e" stroke="#747e83"/><path d="M67 82h168M67 128h168" stroke="#3a4247"/><circle cx="119" cy="103" r="34" fill="#0c1013" stroke="#676f75" stroke-width="6"/><circle cx="119" cy="103" r="24" fill="#15272a" stroke="#4c696b"/><circle cx="119" cy="103" r="14" fill="#080b0d"/><path d="M111 87a17 17 0 0 1 20 10" stroke="#9ab8b8" stroke-width="3" opacity=".5"/><circle cx="198" cy="103" r="16" fill="#101518" stroke="#677179"/><circle cx="198" cy="103" r="8" fill="#23393c"/><circle cx="216" cy="76" r="3" fill="#ff5424"/><path d="M119 147v24m-36 3h72" stroke="#555e65" stroke-width="7"/><text x="68" y="45" fill="#9ca5aa" font-size="10" font-family="sans-serif">STEREO VISION</text>`;
    else if(type==='robot') content=`<ellipse cx="155" cy="167" rx="82" ry="13" fill="#07090b"/><path d="M94 141h120l-14 22h-91z" fill="#444d53" stroke="#7c878e"/><path d="M143 145V94l30-29" fill="none" stroke="#88959b" stroke-width="25" stroke-linecap="round"/><path d="m172 64-45-24-34 41" fill="none" stroke="#c2c8cb" stroke-width="19" stroke-linecap="round"/><circle cx="173" cy="64" r="17" fill="#2b3237" stroke="#8c969d" stroke-width="4"/><circle cx="173" cy="64" r="6" fill="#ff4b13"/><circle cx="143" cy="98" r="16" fill="#3c454b" stroke="#a3adb2" stroke-width="3"/><circle cx="126" cy="40" r="12" fill="#3b444a"/><path d="m92 79-10 18 11 10m-1-28 14 13-4 15" stroke="#b7c0c5" stroke-width="5" fill="none"/><path d="M145 132h25v9h-25z" fill="#ff5322"/>`;
    else if(type==='tool') content=`<path d="m115 52 17-17 30 30-17 17z" fill="#8b959c"/><path d="m137 73 56 57-19 19-56-57z" fill="#2a3238" stroke="#7b858d"/><path d="m159 121 12-12 17 17-12 12z" fill="#ff4c17"/><path d="M98 102 80 84 66 98l18 18-23 45 15 15 43-26 16 16 14-15-20-20-31-29z" fill="#939ba2" stroke="#c8cfd4"/><circle cx="76" cy="160" r="4" fill="#272f34"/>`;
    else content=`<path d="m72 38 143 0 18 18v104l-18 17H72l-17-17V56z" fill="#23433b" stroke="#687c70" stroke-width="1.5"/><path d="M66 50h155v113H66z" fill="#1d372f" stroke="#3a5a4e"/><g stroke="#6e8b67" stroke-width="1" fill="none"><path d="M95 64v20h25M70 111h40v21h29M168 60v22h25v33h25M161 142h34v18M96 153v-10h30M195 131h22"/></g><rect x="116" y="77" width="55" height="55" rx="4" fill="#101514" stroke="#929b8d"/><rect x="124" y="85" width="39" height="39" rx="2" fill="#303b37"/><text x="131" y="105" fill="#cbd4c9" font-size="9" font-family="sans-serif">开发工具</text><text x="131" y="117" fill="#8f9e94" font-size="7" font-family="sans-serif">EDGE AI</text><g fill="#a6a792">${Array.from({length:12},(_,i)=>`<rect x="${81+i*10}" y="43" width="4" height="9"/><rect x="${81+i*10}" y="162" width="4" height="9"/>`).join('')}</g><rect x="52" y="66" width="22" height="28" rx="2" fill="#9da5a5"/><rect x="52" y="108" width="22" height="36" rx="2" fill="#798587"/><rect x="213" y="65" width="25" height="42" rx="2" fill="#929f9e"/><rect x="212" y="119" width="24" height="25" rx="2" fill="#bac1be"/><g fill="#d0cba4"><circle cx="77" cy="59" r="4"/><circle cx="209" cy="152" r="4"/><circle cx="77" cy="152" r="4"/><circle cx="209" cy="59" r="4"/></g><circle cx="188" cy="143" r="3" fill="#ff633b"/><path d="M95 70h12M95 75h12M179 93h12M179 100h12M179 108h12" stroke="#849c89" stroke-width="4"/>`;
    return `<svg class="device-art" viewBox="0 0 300 200" role="img" aria-label="设备造型示意图"><ellipse cx="150" cy="176" rx="91" ry="8" fill="#000" opacity=".16"/>${content}</svg>`;
  }

export function Icon({name, size=20}) { return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name] || paths.grid} /></svg> }
export function DeviceArt({category = ''}) {
 const type = /视觉|相机|传感/.test(category) ? 'camera' : /机器人/.test(category) ? 'robot' : /工具|电机|存储|音频/.test(category) ? 'tool' : 'board'
 return <div className="device-illustration"><div dangerouslySetInnerHTML={{__html:art(type)}} /><small>设备示意</small></div>
}

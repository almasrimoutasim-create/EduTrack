import{c as Ze,b as xe,k as et,j as e}from"./vendor-react-BF5NB7vo.js";import{a as v,k as tt,P as fe,b1 as st,bd as lt,a_ as rt,bx as at,aU as ot,Q as nt,aj as dt,cm as it,U as ct,ai as Ae,b as ve}from"./vendor-utils-Ch2HGzxr.js";import{u as xt,a as pt,C as Be,b as q,e as Z}from"./index-DJWapPj-.js";import{I as ee}from"./input-IjtQbg7E.js";import{B as Ee}from"./badge-DYMuld5y.js";import{C as Fe}from"./checkbox-CawVG0IO.js";import{P as ht}from"./PageHeader-D77XgYzm.js";import"./vendor-pdf-Cbiv4jYy.js";import"./vendor-media-Byjjme_t.js";import"./vendor-ui-DEGroZFe.js";const Ne=[{id:"green",name:"أخضر زمردي سوداني",bg:"#f0fdf4",border:"#14532d",accent:"#15803d",text:"#0f172a",stamp:"#1e3a8a",headerBg:"#dcfce7"},{id:"gold",name:"ذهبي ملكي رسمي",bg:"#fefce8",border:"#b45309",accent:"#d97706",text:"#1c1917",stamp:"#1e3a8a",headerBg:"#fef08a"},{id:"navy",name:"أزرق كحلي أكاديمي",bg:"#f0f9ff",border:"#1e3a8a",accent:"#2563eb",text:"#0f172a",stamp:"#991b1b",headerBg:"#e0f2fe"},{id:"white",name:"أبيض وأسود رسمي",bg:"#ffffff",border:"#000000",accent:"#000000",text:"#000000",stamp:"#1e3a8a",headerBg:"#f1f5f9"}],bt=[{name:"القرآن الكريم والتجويد",max:100,min:50},{name:"التربية الإسلامية",max:100,min:50},{name:"اللغة العربية",max:100,min:50},{name:"اللغة الإنجليزية",max:100,min:50},{name:"الرياضيات",max:100,min:50},{name:"العلوم العامة والبيئة",max:100,min:50},{name:"الدراسات الاجتماعية",max:100,min:50},{name:"التكنولوجيا والمهن",max:100,min:50},{name:"الحاسوب والتقنية",max:100,min:50}];function pe(d){if(d==null||isNaN(d))return"—";const t=Math.floor(d),h=Math.round((d-t)*10)/10,k=["","واحد","اثنان","ثلاثة","أربعة","خمسة","ستة","سبعة","ثمانية","تسعة","عشرة","إحدى عشر","اثنا عشر","ثلاثة عشر","أربعة عشر","خمسة عشر","ستة عشر","سبعة عشر","ثمانية عشر","تسعة عشر"],S=["","","عشرون","ثلاثون","أربعون","خمسون","ستون","سبعون","ثمانون","تسعون"],r=["","مائة","مائتان","ثلاثمائة","أربعمائة","خمسمائة","ستمائة","سبعمائة","ثمانمائة","تسعمائة"],c=["","ألف","ألفان","ثلاثة آلاف","أربعة آلاف","خمسة آلاف","ستة آلاف","سبعة آلاف","ثمانية آلاف","تسعة آلاف"];let j="";if(t===0)j="صفر";else{let G=Math.floor(t/1e3),b=t%1e3,M=Math.floor(b/100),n=b%100;if(G>0&&(j+=c[G]||`${G} ألف`),M>0&&(j!==""&&(j+=" و"),j+=r[M]),n>0)if(j!==""&&(j+=" و"),n<20)j+=k[n];else{let P=Math.floor(n/10),C=n%10;C>0?j+=k[C]+" و"+S[P]:j+=S[P]}}let p=j+" درجة";return h>=.4&&h<=.6?p+=" ونصف":h>0&&(p+=` و ${Math.round(h*10)} من عشرة`),p+" لا غير"}function se(d){return d==null||isNaN(d)?{label:"—",color:"#4b5563",status:"—"}:d>=90?{label:"ممتاز",color:"#15803d",status:"ناجح بتفوق"}:d>=80?{label:"جيد جداً",color:"#0369a1",status:"ناجح وينقل"}:d>=65?{label:"جـيـد",color:"#b45309",status:"ناجح وينقل"}:d>=50?{label:"مقبول",color:"#c2410c",status:"ناجح وينقل"}:{label:"ضعــيف",color:"#dc2626",status:"له دور ثانٍ"}}function we({children:d,isLandscape:t=!1}){const h=ve.useRef(null),[k,S]=ve.useState(1);ve.useEffect(()=>{const j=()=>{if(!h.current)return;const G=h.current.offsetWidth,b=t?1123:794;S(Math.min(1,(G-8)/b))};j();const p=new ResizeObserver(j);return h.current&&p.observe(h.current),()=>p.disconnect()},[t]);const r=t?1123:794,c=t?794:1123;return e.jsx("div",{ref:h,style:{width:"100%",overflow:"hidden"},children:e.jsx("div",{style:{width:r,height:c,transformOrigin:"top right",transform:`scale(${k})`,marginBottom:`${c*k-c}px`},children:d})})}function mt({student:d,items:t,attendanceCount:h,schoolName:k,schoolLogo:S,theme:r,termLabel:c,principalName:j,academicYear:p,schoolStage:G,govLocality:b,schoolPhone:M}){const n=t.filter(i=>i.has_grade&&i.score!==null),P=n.reduce((i,m)=>i+Number(m.score||0),0),C=t.reduce((i,m)=>i+Number(m.max_score||100),0),J=Math.round(C/2),$=C>0?Math.round(P/C*100):0,_=se(n.length>0?$:null),H=pe(n.length>0?P:null);return e.jsx("div",{className:"sudan-cert-portrait",style:{backgroundColor:r.bg,color:r.text},dir:"rtl",children:e.jsx("div",{className:"sudan-outer-border",style:{borderColor:r.border},children:e.jsxs("div",{className:"sudan-inner-border",style:{borderColor:r.border},children:[e.jsxs("div",{className:"sudan-header-grid",children:[e.jsxs("div",{className:"sudan-header-side text-center overflow-hidden",children:[e.jsx("p",{className:"font-bold text-[10px] leading-tight",children:"جمهورية السودان"}),e.jsx("p",{className:"font-bold text-[10px] leading-tight",children:"وزارة التربية والتعليم"}),e.jsx("p",{className:"font-bold text-[9px] leading-tight",children:b||"ولاية الخرطوم"}),e.jsx("p",{className:"font-bold text-[9px] leading-tight",children:"إدارة التعليم غير الحكومي والخاص"}),e.jsx("p",{className:"font-bold text-[8px] text-stone-600 leading-tight",children:M?`هاتف: ${M}`:"مكتب تعليم محلية الخرطوم"})]}),e.jsx("div",{className:"sudan-header-side text-center",style:{flexDirection:"column",justifyContent:"center",alignItems:"center",padding:"6px"},children:S?e.jsx("img",{src:S,alt:"School Logo",style:{width:"100%",height:"100%",objectFit:"contain",maxWidth:"100%",maxHeight:"100%"}}):e.jsx("div",{className:"w-full h-full border border-dashed rounded flex items-center justify-center text-[9px] font-bold text-stone-500",style:{borderColor:r.border},children:"شعار المدرسة"})}),e.jsxs("div",{className:"sudan-header-center text-center",children:[e.jsx("div",{className:"bismillah text-xs font-bold mb-0.5",children:"بسم الله الرحمن الرحيم"}),e.jsx("div",{className:"flex justify-center my-0.5",children:e.jsxs("svg",{className:"w-8 h-8 opacity-85",viewBox:"0 0 100 100",fill:"none",stroke:r.border,strokeWidth:"3",children:[e.jsx("circle",{cx:"50",cy:"50",r:"45",strokeWidth:"2",strokeDasharray:"4 2"}),e.jsx("polygon",{points:"50,15 62,38 88,40 68,58 74,84 50,70 26,84 32,58 12,40 38,38",fill:r.headerBg,stroke:r.border,strokeWidth:"2"}),e.jsx("text",{x:"50",y:"55",textAnchor:"middle",fontSize:"18",fontWeight:"bold",fill:r.border,children:"🇸🇩"})]})}),e.jsx("h1",{className:"sudan-school-name text-xl font-black",style:{color:r.border},children:k}),e.jsx("p",{className:"font-bold text-[11px] mt-0.5",children:G||"المرحلة الابتدائية والمتوسطة والثانوية (بنين - بنات)"}),e.jsx("div",{className:"sudan-cert-title-badge",style:{backgroundColor:r.headerBg,borderColor:r.border},children:e.jsxs("span",{className:"font-black text-xs",children:["كـشـف در جـا ت ا مـتـحـا ن ",c]})})]}),e.jsxs("div",{className:"grid grid-cols-2 gap-4 text-[10px] mt-2 px-1",children:[e.jsxs("div",{className:"text-right",children:[e.jsx("span",{className:"font-bold",children:"رقم الجلوس:"})," ",e.jsx("span",{className:"font-mono font-bold",children:d.student_id||d.id||"1024"})]}),e.jsxs("div",{className:"text-left",children:[e.jsx("span",{className:"font-bold",children:"العام الدراسي:"})," ",e.jsx("span",{className:"font-mono font-bold",children:p||"2025 / 2026م"})]})]})]}),e.jsx("div",{className:"sudan-student-info-box",style:{borderColor:r.border,backgroundColor:r.headerBg},children:e.jsxs("div",{className:"grid grid-cols-2 md:grid-cols-4 gap-2 text-xs",children:[e.jsxs("div",{children:[e.jsx("span",{className:"font-bold text-stone-600",children:"اسم التلميـذ: "}),e.jsx("span",{className:"font-black text-sm",children:d.full_name||d.name})]}),e.jsxs("div",{children:[e.jsx("span",{className:"font-bold text-stone-600",children:"الصـف الدراسي: "}),e.jsx("span",{className:"font-bold",children:d.grade||"الثالث المتوسط"})]}),e.jsxs("div",{children:[e.jsx("span",{className:"font-bold text-stone-600",children:"الشعبـة / الفصل: "}),e.jsx("span",{className:"font-bold",children:d.section||"أ"})]}),e.jsxs("div",{children:[e.jsx("span",{className:"font-bold text-stone-600",children:"التقدير العام: "}),e.jsxs("span",{className:"font-black",style:{color:_.color},children:[_.label," (",$,"%)"]})]})]})}),e.jsx("div",{className:"sudan-table-container",children:e.jsxs("table",{className:"sudan-subjects-table",style:{borderColor:r.border},children:[e.jsx("thead",{children:e.jsxs("tr",{style:{backgroundColor:r.headerBg},children:[e.jsx("th",{className:"w-8",children:"#"}),e.jsx("th",{className:"text-right px-2",children:"المـــادة الدراســـية"}),e.jsx("th",{className:"w-20",children:"النهاية الكبرى"}),e.jsx("th",{className:"w-20",children:"النهاية الصغرى"}),e.jsx("th",{className:"w-20",children:"أعمال السنة (20%)"}),e.jsx("th",{className:"w-24",children:"الامتحان التحريري (80%)"}),e.jsx("th",{className:"w-24",children:"الدرجة المحصلة"}),e.jsx("th",{className:"text-right px-2",children:"تفقيط درجة المادة"}),e.jsx("th",{className:"w-20",children:"التقدير"})]})}),e.jsxs("tbody",{children:[t.map((i,m)=>{const R=i.has_grade&&i.score!==null,z=R?Number(i.score):0,te=Number(i.max_score||100),W=Math.round(te/2),le=R?Math.round(z*.2):"—",X=R?Math.round(z*.8):"—",he=R?pe(z).replace(" لا غير",""):"غ/م",D=R?se(z/te*100):{label:"—",color:"#4b5563"};return e.jsxs("tr",{className:m%2===1?"bg-black/[0.02]":"",children:[e.jsx("td",{className:"font-mono text-center text-xs",children:m+1}),e.jsx("td",{className:"font-bold text-right px-2 text-xs",children:i.subject_name}),e.jsx("td",{className:"font-mono text-center text-xs",children:te}),e.jsx("td",{className:"font-mono text-center text-xs",children:W}),e.jsx("td",{className:"font-mono text-center text-xs text-stone-600",children:le}),e.jsx("td",{className:"font-mono text-center text-xs text-stone-600",children:X}),e.jsx("td",{className:"font-mono font-black text-center text-sm",children:R?z:"—"}),e.jsx("td",{className:"text-right px-2 text-[11px] font-bold text-stone-700",children:he}),e.jsx("td",{className:"font-bold text-center text-xs",style:{color:D.color},children:D.label})]},m)}),e.jsxs("tr",{className:"sudan-total-row",style:{backgroundColor:r.headerBg},children:[e.jsx("td",{colSpan:2,className:"font-black text-right px-3 text-xs",children:"المجموع الكلي والنتيجة العامة"}),e.jsx("td",{className:"font-mono font-black text-center text-xs",children:C}),e.jsx("td",{className:"font-mono font-black text-center text-xs",children:J}),e.jsxs("td",{colSpan:2,className:"font-bold text-center text-xs",children:["النسبة المئوية: ",e.jsxs("span",{className:"font-mono font-black text-sm",children:[$,"%"]})]}),e.jsx("td",{className:"font-mono font-black text-center text-base",children:n.length>0?P:"—"}),e.jsx("td",{className:"font-bold text-right px-2 text-xs",style:{color:_.color},children:_.status}),e.jsx("td",{className:"font-black text-center text-xs",style:{color:_.color},children:_.label})]})]})]})}),e.jsxs("div",{className:"sudan-tafqeet-bar flex items-center justify-between p-2 rounded-lg my-1.5 border",style:{borderColor:r.border,backgroundColor:r.headerBg},children:[e.jsxs("div",{children:[e.jsx("span",{className:"font-bold text-xs",children:"المجموع العام بالحروف العربية: "}),e.jsx("span",{className:"font-black text-sm text-emerald-950",children:H})]}),e.jsxs("div",{className:"text-xs font-bold",children:[e.jsx("span",{children:"درجة النجاح العامة: "}),e.jsx("span",{className:"font-mono text-stone-700",children:"50% فما فوق"})]})]}),e.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-3 my-1",children:[e.jsxs("div",{className:"space-y-1",children:[e.jsx("p",{className:"font-bold text-xs",children:"سجل الحضور والمواظبة والتلميذ:"}),e.jsxs("table",{className:"sudan-mini-table",style:{borderColor:r.border},children:[e.jsx("thead",{children:e.jsxs("tr",{style:{backgroundColor:r.headerBg},children:[e.jsx("th",{children:"عدد أيام السنة"}),e.jsx("th",{children:"أيام الغياب"}),e.jsx("th",{children:"بعذر مقبول"}),e.jsx("th",{children:"بدون عذر"}),e.jsx("th",{children:"المواظبة والسلوك"})]})}),e.jsx("tbody",{children:e.jsxs("tr",{children:[e.jsx("td",{className:"font-mono text-center",children:"180"}),e.jsx("td",{className:"font-mono font-bold text-center",children:h}),e.jsx("td",{className:"font-mono text-center",children:Math.min(h,2)}),e.jsx("td",{className:"font-mono text-center",children:Math.max(0,h-2)}),e.jsx("td",{className:"font-bold text-center text-emerald-700",children:"ممتاز"})]})})]})]}),e.jsxs("div",{className:"sudan-remarks-card border rounded-lg p-2 flex flex-col justify-between",style:{borderColor:r.border},children:[e.jsxs("div",{children:[e.jsx("p",{className:"font-bold text-xs",children:"توصيات مرشد الصف ولجنة الكنترول:"}),e.jsx("p",{className:"text-xs mt-1 text-stone-700 leading-snug",children:n.length>0?$>=85?"تلميذ متميز ومجتهد خلقاً وعفواً وأكاديمياً. ينصح بمواصلة الاجتهاد والتفوق.":"أداء جيد نوصي بمواصلة المتابعة المنزلية الدورية لضمان الاستمرار.":"جاري استكمال رصد باقي المواد من قبل الكنترول."})]}),e.jsx("p",{className:"text-[10px] text-stone-500 font-bold mt-1",children:"تاريخ استئناف الدراسة للفترة القادمة: 01 / 09 / 2026م"})]})]}),e.jsxs("div",{className:"sudan-signatures-bar flex items-center justify-between pt-3 mt-1 border-t",style:{borderColor:r.border},children:[e.jsxs("div",{className:"text-center space-y-4 w-1/4",children:[e.jsx("p",{className:"font-bold text-xs",children:"مرشد الصف"}),e.jsx("p",{className:"font-bold text-xs border-b border-black pb-1 w-28 mx-auto",children:"........................"})]}),e.jsxs("div",{className:"text-center space-y-4 w-1/4",children:[e.jsx("p",{className:"font-bold text-xs",children:"رئيس لجنة الامتحانات"}),e.jsx("p",{className:"font-bold text-xs border-b border-black pb-1 w-28 mx-auto",children:"........................"})]}),e.jsx("div",{className:"flex items-center justify-center w-1/4",children:e.jsx("span",{className:"font-black text-sm text-stone-700",children:"الختم"})}),e.jsxs("div",{className:"text-center space-y-4 w-1/4",children:[e.jsx("p",{className:"font-bold text-xs",children:"مدير المدرسة"}),e.jsx("p",{className:"font-black text-xs text-stone-900",children:j||"هند يوسف حماد علي"})]})]}),e.jsx("div",{className:"sudan-footer-notice text-center font-bold text-[10px] pt-1",children:"( تــنــبــيــه : أي   كــشــط   أ و   تــعــد يــل   أ و   شــطــب   يــلــغــي   هــذ ه   ا لــشــهــا د ة   تــمــا مــاً )"})]})})})}function ft({student:d,items:t,attendanceCount:h,schoolName:k,schoolLogo:S,theme:r,termLabel:c,principalName:j,govLocality:p,academicYear:G,schoolStage:b,phone:M}){const n=t.filter(i=>i.has_grade&&i.score!==null),P=n.reduce((i,m)=>i+Number(m.score||0),0),C=t.reduce((i,m)=>i+Number(m.max_score||100),0),J=Math.round(C/2),$=C>0?Math.round(P/C*100):0,_=se(n.length>0?$:null),H=pe(n.length>0?P:null);return e.jsx("div",{className:"pro-cert-page-landscape",style:{backgroundColor:r.bg,color:r.text},dir:"rtl",children:e.jsx("div",{className:"pro-marksheet-border",style:{borderColor:r.border},children:e.jsxs("div",{className:"marksheet-inner-flex",children:[e.jsxs("div",{className:"pro-header-grid",children:[e.jsxs("div",{className:"header-box-side flex flex-col items-center justify-center text-center overflow-hidden",style:{borderColor:r.border},children:[e.jsx("p",{className:"font-bold text-[10px] leading-tight",children:"جمهورية السودان"}),e.jsx("p",{className:"font-bold text-[9px] leading-tight",children:p||"ولاية الخرطوم"}),e.jsx("p",{className:"font-bold text-[9px] leading-tight",children:"وزارة التربية والتعليم"}),e.jsx("p",{className:"font-bold text-[8px] leading-tight",children:b||"التعليم الخاص"})]}),e.jsxs("div",{className:"header-box-center text-center",children:[e.jsx("div",{className:"bismillah-calligraphy text-sm font-bold",children:"بسم الله الرحمن الرحيم"}),e.jsx("h1",{className:"pro-school-title text-2xl font-black my-0.5",style:{color:r.border},children:k}),e.jsx("p",{className:"font-bold text-xs tracking-wide",children:"إبتدائي ومتوسط وثانوي (بنين - بنات)"})]}),e.jsx("div",{className:"header-box-side flex items-center justify-center overflow-hidden",style:{borderColor:r.border,padding:"6px"},children:S?e.jsx("img",{src:S,alt:"School Logo",style:{width:"100%",height:"100%",objectFit:"contain",maxWidth:"100%",maxHeight:"100%"}}):e.jsx("div",{className:"w-full h-full border border-dashed rounded flex items-center justify-center text-[9px] font-bold text-stone-500",style:{borderColor:r.border},children:"شعار المدرسة"})})]}),e.jsxs("div",{className:"pro-meta-bar",style:{borderColor:r.border},children:[e.jsxs("div",{className:"meta-left space-y-1",children:[e.jsxs("p",{children:[e.jsx("span",{className:"lbl font-bold",children:"نتيجة الامتحان للفترة :"})," ",e.jsx("span",{className:"val",children:c})]}),e.jsxs("p",{children:[e.jsx("span",{className:"lbl font-bold",children:"العام الدراســـــــــــي :"})," ",e.jsx("span",{className:"val font-mono",children:G||"2025/2026م"})]}),e.jsxs("p",{children:[e.jsx("span",{className:"lbl font-bold",children:"الاســــــــــــــــــــــم :"})," ",e.jsx("span",{className:"val font-bold text-sm",children:d.full_name||d.name})]})]}),e.jsxs("div",{className:"meta-right space-y-1 text-left",children:[e.jsxs("p",{children:[e.jsx("span",{className:"lbl font-bold",children:"الصــــــــــف :"})," ",e.jsx("span",{className:"val font-bold",children:d.grade||"الثالث المتوسط"})]}),e.jsxs("p",{children:[e.jsx("span",{className:"lbl font-bold",children:"التقــديـــر :"})," ",e.jsxs("span",{className:"val font-bold",style:{color:_.color},children:[_.label," (",$,"%)"]})]})]})]}),e.jsx("div",{className:"pro-table-wrapper",children:e.jsxs("table",{className:"pro-horizontal-table",style:{borderColor:r.border},children:[e.jsx("thead",{children:e.jsxs("tr",{style:{backgroundColor:r.headerBg},children:[e.jsx("th",{className:"th-label-side",style:{borderColor:r.border},children:"الـمـواد"}),t.map((i,m)=>e.jsx("th",{style:{borderColor:r.border},children:i.subject_name},m)),e.jsx("th",{className:"th-total-col",style:{borderColor:r.border},children:"الـمـجـمـوع"})]})}),e.jsxs("tbody",{children:[e.jsxs("tr",{children:[e.jsx("td",{className:"td-label-side",style:{borderColor:r.border},children:"الـقـصــــــوى"}),t.map((i,m)=>e.jsx("td",{className:"font-mono",style:{borderColor:r.border},children:i.max_score||100},m)),e.jsx("td",{className:"font-mono font-bold td-total-col",style:{borderColor:r.border},children:C})]}),e.jsxs("tr",{children:[e.jsx("td",{className:"td-label-side",style:{borderColor:r.border},children:"الـصـغــــــرى"}),t.map((i,m)=>e.jsx("td",{className:"font-mono",style:{borderColor:r.border},children:Math.round((i.max_score||100)/2)},m)),e.jsx("td",{className:"font-mono font-bold td-total-col",style:{borderColor:r.border},children:J})]}),e.jsxs("tr",{className:"tr-scores-row",children:[e.jsx("td",{className:"td-label-side font-bold",style:{borderColor:r.border},children:"درجات التلميذ"}),t.map((i,m)=>{const R=i.has_grade&&i.score!==null;return e.jsx("td",{className:"font-mono font-bold text-sm",style:{borderColor:r.border},children:R?i.score:e.jsx("span",{className:"text-gray-400 font-normal text-[10px]",children:"غ/م"})},m)}),e.jsx("td",{className:"font-mono font-black text-base td-total-col",style:{borderColor:r.border},children:n.length>0?P:"—"})]})]})]})}),e.jsxs("div",{className:"pro-bottom-grid",children:[e.jsxs("div",{className:"left-col space-y-2",children:[e.jsxs("table",{className:"absence-mini-table",style:{borderColor:r.border},children:[e.jsx("thead",{children:e.jsxs("tr",{style:{backgroundColor:r.headerBg},children:[e.jsx("th",{style:{borderColor:r.border},children:"عدد أيام السنة"}),e.jsx("th",{style:{borderColor:r.border},children:"عدد أيام الغياب"}),e.jsx("th",{style:{borderColor:r.border},children:"بعذر مقبول"}),e.jsx("th",{style:{borderColor:r.border},children:"بدون عذر"})]})}),e.jsx("tbody",{children:e.jsxs("tr",{children:[e.jsx("td",{className:"font-mono",style:{borderColor:r.border},children:"180"}),e.jsx("td",{className:"font-mono font-bold",style:{borderColor:r.border},children:h}),e.jsx("td",{className:"font-mono",style:{borderColor:r.border},children:Math.min(h,2)}),e.jsx("td",{className:"font-mono",style:{borderColor:r.border},children:Math.max(0,h-2)})]})})]}),e.jsxs("div",{className:"advisor-remarks-box",style:{borderColor:r.border},children:[e.jsx("p",{className:"font-bold text-xs",children:"ملاحظات مرشد الصف :"}),e.jsx("p",{className:"text-xs mt-1 leading-relaxed",children:n.length>0?$>=85?"تلميذ منضبط وممتاز أكاديمياً وخلقياً. نتمنى له مزيداً من التقدم والاجتهاد.":"أداء جيد نوصي بمواصلة الاجتهاد والمتابعة الدورية.":"جاري استكمال رصد باقي المواد."}),e.jsxs("div",{className:"advisor-sig-row flex justify-between text-xs mt-2",children:[e.jsx("span",{children:"التوقيع :"}),e.jsx("span",{className:"border-b border-black w-28 text-center font-bold",children:"مرشد الصف"})]})]})]}),e.jsxs("div",{className:"details-col space-y-1.5",children:[e.jsxs("p",{className:"detail-line",children:[e.jsx("span",{className:"lbl font-bold",children:"المجمـوع بالحــروف :"}),e.jsx("span",{className:"val font-bold",children:H})]}),e.jsxs("p",{className:"detail-line",children:[e.jsx("span",{className:"lbl font-bold",children:"درجــة النـجــــــــاح :"}),e.jsx("span",{className:"val text-[11px]",children:"أي مادة = 50% من الدرجة الكاملة (نصف الدرجة الكاملة)"})]}),e.jsxs("p",{className:"detail-line",children:[e.jsx("span",{className:"lbl font-bold",children:"إسم مدير المدرسة :"}),e.jsx("span",{className:"val font-bold",children:j||""})]}),e.jsxs("p",{className:"detail-line",children:[e.jsx("span",{className:"lbl font-bold",children:"تاريخ إصدار النتيجة :"}),e.jsxs("span",{className:"val font-mono",children:[new Date().toLocaleDateString("ar-SA"),"م"]})]}),e.jsx("div",{className:"flex items-center justify-center",children:e.jsx("span",{className:"font-black text-sm text-stone-700",children:"الختم"})})]})]}),e.jsx("div",{className:"pro-footer-warning text-center font-bold text-xs pt-1",children:"(أ ي   كـشـط   أ و   تـعـد يـل   يـلـغـي   هـذ ه   ا لـشـهـا د ة)"})]})})})}function gt({student:d,schoolName:t,schoolLogo:h,theme:k,govLocality:S,schoolStage:r,percentage:c,phone:j}){return e.jsx("div",{className:"pro-cert-page-landscape",style:{backgroundColor:k.bg,color:k.text},dir:"rtl",children:e.jsxs("div",{className:"pro-cover-grid",children:[e.jsx("div",{className:"pro-rounded-panel",style:{borderColor:k.border,backgroundColor:"#ffffff",borderRadius:"20px",borderWidth:"1.4px",boxShadow:"0 4px 24px rgba(0,0,0,0.04)"},children:e.jsxs("div",{className:"panel-inner flex flex-col h-full p-6 justify-between",style:{fontFamily:"'Cairo', sans-serif"},children:[e.jsx("div",{className:"text-center",children:e.jsxs("div",{className:"inline-flex items-center gap-2 bg-stone-900 text-white rounded-full px-5 py-1.5 shadow-sm",children:[e.jsx("span",{className:"h-1.5 w-1.5 rounded-full bg-white/80"}),e.jsx("span",{className:"font-black text-[11px] tracking-wide",children:"ابنتنا / ابننا التلميذ"}),e.jsx("span",{className:"h-1.5 w-1.5 rounded-full bg-white/80"})]})}),e.jsx("div",{className:"space-y-2.5 py-3",children:["عوّد ابنك على الصدق والصلاة وإكرام الآخرين.","تأكد من صداقته لأصدقاء أخيار.","زيارة المدرسة مهمة لأنها تكمل دور المدرسة العلمية والتربوية.","حافظ على صلواتك وداوم على قراءة القرآن.","اجتهد في دراستك لتنل مستقبلًا مشرقًا.","احترام المعلم واجب."].map(p=>e.jsxs("div",{className:"flex items-start gap-2.5 text-right",children:[e.jsx("span",{className:"h-1.5 w-1.5 rounded-full bg-emerald-500 mt-2 shrink-0"}),e.jsx("span",{className:"text-[11px] font-semibold leading-relaxed text-stone-700 flex-1",children:p})]},p))}),e.jsx("div",{className:"rounded-2xl border border-amber-100 bg-amber-50/70 px-4 py-3 text-center",children:e.jsx("span",{className:"font-black text-[11px] text-amber-900 tracking-wide",children:"“ كل المعلم أن يكون رسولًا ”"})}),e.jsxs("div",{className:"pt-3",children:[e.jsx("div",{className:"text-center mb-2.5",children:e.jsx("span",{className:"inline-block bg-white border border-stone-900 rounded-full px-5 py-1 text-[10px] font-black tracking-widest",children:"التقدير"})}),e.jsx("div",{className:"space-y-1.5",children:[{range:"100% → 80%",grade:"ممتاز",color:"bg-emerald-500"},{range:"80% → 75%",grade:"جيد جدًا",color:"bg-sky-500"},{range:"75% → 60%",grade:"جيد",color:"bg-amber-500"},{range:"60% → 50%",grade:"مقبول",color:"bg-orange-500"},{range:"< 50%",grade:"ضعيف",color:"bg-rose-500"}].map(p=>e.jsxs("div",{className:"flex items-center justify-between bg-stone-50 rounded-xl px-3 py-1.5 border border-stone-100",children:[e.jsx("span",{className:"text-[10.5px] font-bold text-stone-600",children:p.range}),e.jsxs("span",{className:"flex items-center gap-2",children:[e.jsx("span",{className:"text-[11px] font-black text-stone-900",children:p.grade}),e.jsx("span",{className:`h-2 w-2 rounded-full ${p.color}`})]})]},p.grade))})]})]})}),e.jsx("div",{className:"pro-rounded-panel",style:{borderColor:k.border,backgroundColor:"#ffffff",borderRadius:"20px",borderWidth:"1.4px",boxShadow:"0 4px 24px rgba(0,0,0,0.04)"},children:e.jsxs("div",{className:"panel-inner flex flex-col h-full items-center text-center p-6 justify-between",style:{fontFamily:"'Cairo', sans-serif"},children:[e.jsxs("div",{className:"w-full",children:[e.jsx("div",{className:"flex justify-center mb-3",children:h?e.jsx("div",{className:"h-16 w-16 rounded-2xl bg-white border border-stone-100 shadow-sm p-1.5 flex items-center justify-center",children:e.jsx("img",{src:h,alt:"شعار المدرسة",className:"h-full w-full object-contain"})}):e.jsx("div",{className:"h-14 w-14 rounded-2xl bg-gradient-to-br from-stone-900 to-stone-700 flex items-center justify-center text-white shadow-md",children:"✦"})}),e.jsx("p",{className:"font-bold text-[10px] tracking-[0.14em] text-stone-400 uppercase",children:S||"ولاية الخرطوم – محلية الشهداء وسوبا"}),e.jsx("p",{className:"font-bold text-[10px] text-stone-500 mt-0.5",children:"وزارة التربية والتعليم"}),e.jsx("h2",{className:"font-black text-[17px] leading-relaxed mt-2.5",style:{color:k.border,fontFamily:"'Cairo', sans-serif"},children:t}),e.jsx("p",{className:"font-semibold text-[11px] text-stone-500 mt-1 tracking-wide",children:r||"الإبتدائية والمتوسطة والثانوية — بنين / بنات"}),e.jsx("div",{className:"h-px bg-stone-100 my-4 w-[60%] mx-auto"})]}),e.jsx("div",{className:"w-full",children:e.jsx("div",{className:"mx-auto w-[82%] rounded-full border-2 py-2.5 px-4 text-center",style:{borderColor:k.border,backgroundColor:"#ffffff"},children:e.jsx("span",{className:"font-black text-[11px] tracking-[0.16em] text-stone-900",children:"نتيجة الفترة الدراسية"})})}),e.jsxs("div",{className:"w-full space-y-3 mt-4",children:[e.jsxs("div",{className:"flex items-center gap-3 bg-stone-50 rounded-xl px-3.5 py-2.5 border border-stone-100",children:[e.jsx("span",{className:"font-bold text-[10px] text-stone-500 shrink-0 w-[92px] text-right",children:"اسم التلميذ / الطالب"}),e.jsx("span",{className:"flex-1 font-bold text-[12px] text-stone-900 text-center truncate",children:d?.full_name||d?.name||""})]}),e.jsxs("div",{className:"flex items-center gap-3 bg-stone-50 rounded-xl px-3.5 py-2.5 border border-stone-100",children:[e.jsx("span",{className:"font-bold text-[10px] text-stone-500 shrink-0 w-[92px] text-right",children:"الصف"}),e.jsx("span",{className:"flex-1 font-bold text-[12px] text-stone-900 text-center truncate",children:d?.grade||""})]}),e.jsxs("div",{className:"flex items-center gap-3 bg-stone-900 rounded-xl px-3.5 py-3 text-white shadow-md",children:[e.jsx("span",{className:"font-bold text-[10px] text-white/70 shrink-0 w-[92px] text-right",children:"النسبة المئوية"}),e.jsx("span",{className:"flex-1 font-black text-[14px] text-center tracking-wide",children:typeof c<"u"&&c!==null&&c!==""&&!isNaN(c)?`${c}%`:""})]})]})]})})]})})}function Lt(){const{language:d}=xt(),t=d==="ar",h=Ze(),{user:k}=pt(),[S,r]=v.useState("all"),[c,j]=v.useState("all"),[p,G]=v.useState(""),[b,M]=v.useState([]),[n,P]=v.useState(null),[C,J]=v.useState(!1),[$,_]=v.useState("landscape"),[H,i]=v.useState("green"),[m,R]=v.useState("front"),[z,te]=v.useState(""),[W,le]=v.useState(""),[X,he]=v.useState(""),[D,ke]=v.useState(""),[K,$e]=v.useState(""),[V,Se]=v.useState(""),[Y,Ce]=v.useState(""),{data:re=[],isLoading:Ge}=xe({queryKey:["print-results-students"],queryFn:()=>Z.Student.list("full_name",1e3)}),{data:Ie=[],isLoading:Re}=xe({queryKey:["print-results-grades"],queryFn:()=>Z.StudentGrade.list("-created_at",5e3)}),{data:We=[],isLoading:qe}=xe({queryKey:["print-results-subjects"],queryFn:()=>Z.Subject.list()}),{data:De=[]}=xe({queryKey:["print-results-attendance"],queryFn:()=>Z.Attendance.list("-date",5e3)}),{data:_e=[]}=xe({queryKey:["print-results-settings"],queryFn:()=>Z.SystemSetting.list("-created_at",1)}),x=_e.length>0?_e[0]:null;v.useEffect(()=>{x&&(x.school_name_ar&&te(x.school_name_ar),x.school_logo&&le(x.school_logo),x.principal_name&&he(x.principal_name),x.gov_locality&&Ce(x.gov_locality),x.academic_year&&ke(x.academic_year),x.school_stage&&$e(x.school_stage),x.school_phone&&Se(x.school_phone))},[x]);const ge=et({mutationFn:async()=>{const s=localStorage.getItem("portal_school_id")||k?.school_id||null,o={school_name_ar:z||null,school_logo:W||null,principal_name:X||null,gov_locality:Y||null,academic_year:D||null,school_stage:K||null,school_phone:V||null,school_id:s};return x?.id?await Z.SystemSetting.update(x.id,o):await Z.SystemSetting.create(o)},onSuccess:()=>{h.invalidateQueries({queryKey:["print-results-settings"]}),q.success(t?"تم حفظ إعدادات المدرسة بنجاح!":"Settings saved successfully!")},onError:s=>{console.error("[SystemSetting save error]",s);const o=s?.message||"";o.includes("401")||o.includes("Unauthorized")?q.error(t?"فشل الحفظ: انتهت الجلسة، سجّل دخولك مرة أخرى كمسؤول":"Save failed: Unauthorized - please re-login as admin"):o.includes("principal_name")||o.includes("column")?q.error(t?"فشل الحفظ: قاعدة البيانات تحتاج تحديث، أعد تشغيل الخادم (npm run dev)":"Save failed: DB schema needs migration - restart server"):q.error(t?`فشل حفظ الإعدادات: ${o}`:`Failed to save: ${o}`)}}),Oe=s=>{const o=s.target.files[0];if(!o)return;if(o.size>4*1024*1024){q.error(t?"حجم الصورة يجب أن يكون أقل من 4 ميجابايت":"Image size must be less than 4MB");return}const u=new FileReader;u.onload=y=>{typeof y.target?.result=="string"&&(le(y.target.result),q.success(t?"تم تحديث الشعار بنجاح":"Logo updated"))},u.readAsDataURL(o)},l=v.useMemo(()=>Ne.find(s=>s.id===H)||Ne[0],[H]),Ue=v.useMemo(()=>{const s=re.map(o=>o.grade).filter(Boolean);return[...new Set(s)].sort()},[re]),ue={all:t?"جميع الفصول":"All Terms","Term 1":t?"الفصل الأول":"Term 1","Term 2":t?"الفصل الثاني":"Term 2","Term 3":t?"الفصل الثالث":"Term 3",Final:t?"الامتحان النهائي":"Final"},g=v.useMemo(()=>re.filter(s=>{const o=S==="all"||s.grade===S,u=!p||(s.full_name||"").toLowerCase().includes(p.toLowerCase())||(s.student_id||"").toLowerCase().includes(p.toLowerCase());return o&&u}),[re,S,p]),ae=s=>{const o=String(s.student_id||s.id),u=String(s.grade||"").trim(),y=u.replace(/\D/g,""),N=Ie.filter(a=>{const f=String(a.student_id),w=f===o||f===String(s.id),I=c==="all"||a.term===c;return w&&I}),T=We.filter(a=>{if(!a.grade)return!0;const f=String(a.grade).trim(),w=f.replace(/\D/g,"");return f===u||y&&w===y}),L=[],A=new Set;return(T.length>0?T:bt).forEach(a=>{const f=a.name||a.subject_name;A.add(f.toLowerCase());const w=N.find(I=>(I.subject_name||"").split(" - ")[0].trim().toLowerCase()===f.toLowerCase());w?L.push({id:w.id,subject_name:f,score:w.score,max_score:w.max_score||100,grade_label:w.grade_label,term:w.term||(c!=="all"?c:"الفصل الأول"),teacher_name:w.teacher_name||a.teacher_name||"—",notes:w.notes||"",has_grade:!0}):L.push({id:`subj-${a.id||f}`,subject_name:f,score:null,max_score:a.max||100,grade_label:"—",term:c!=="all"?c:"—",teacher_name:a.teacher_name||"—",notes:"لم ترصد بعد",has_grade:!1})}),N.forEach(a=>{const f=(a.subject_name||"").split(" - ")[0].trim();A.has(f.toLowerCase())||(A.add(f.toLowerCase()),L.push({id:a.id,subject_name:a.subject_name,score:a.score,max_score:a.max_score||100,grade_label:a.grade_label,term:a.term||"الفصل الأول",teacher_name:a.teacher_name||"—",notes:a.notes||"",has_grade:!0}))}),L},je=s=>{const o=String(s.student_id||s.id);return De.filter(u=>{const y=String(u.student_id);return(y===o||y===String(s.id))&&u.status==="absent"}).length},He=s=>{M(o=>o.includes(s)?o.filter(u=>u!==s):[...o,s])},ze=()=>{b.length===g.length&&g.length>0?(M([]),q.info(t?"تم إلغاء تحديد جميع الطلاب":"Deselected all students")):(M(g.map(s=>s.id)),q.success(t?`تم تحديد ${g.length} طالب للطباعة`:`Selected ${g.length} students`))},Ke=s=>{P(s),J(!0)},be=(s=null)=>{let o=[];if(s&&s.length>0?o=s:b.length>0?o=re.filter(a=>b.includes(a.id)):n?o=[n]:g.length>0&&(o=g,M(g.map(a=>a.id)),q.info(t?`تم تحديد جميع طلاب القائمة (${g.length}) وتمريرهم للطباعة تلقائياً`:`Selected all ${g.length} students for printing`)),o.length===0){q.error(t?"لا يوجد طلاب متاحون للطباعة حالياً":"No students available to print");return}const u=c!=="all"?ue[c]:t?"الفصل الأول":"Term 1",y=z||x?.school_name_ar||"مدارس الأستاذ سمير القرآنية الخاصة",N=W||x?.school_logo||"",T=X||x?.principal_name||"هند يوسف حماد علي";let L="";o.forEach(a=>{const f=ae(a),w=je(a),I=f.filter(B=>B.has_grade&&B.score!==null),ne=I.reduce((B,E)=>B+Number(E.score||0),0),de=f.reduce((B,E)=>B+Number(E.max_score||100),0),Me=Math.round(de/2),O=de>0?Math.round(ne/de*100):0,Q=se(I.length>0?O:null),Pe=pe(I.length>0?ne:null);if($==="portrait"){let B="";f.forEach((E,ie)=>{const U=E.has_grade&&E.score!==null,F=U?Number(E.score):0,ce=Number(E.max_score||100),Qe=Math.round(ce/2),Je=U?Math.round(F*.2):"—",Xe=U?Math.round(F*.8):"—",Ve=U?pe(F).replace(" لا غير",""):"غ/م",Te=U?se(F/ce*100):{label:"—",color:"#4b5563"};B+=`
            <tr class="${ie%2===1?"bg-black-subtle":""}">
              <td class="font-mono text-center">${ie+1}</td>
              <td class="font-bold text-right px-2">${E.subject_name}</td>
              <td class="font-mono text-center">${ce}</td>
              <td class="font-mono text-center">${Qe}</td>
              <td class="font-mono text-center">${Je}</td>
              <td class="font-mono text-center">${Xe}</td>
              <td class="font-mono font-black text-center text-sm">${U?F:"—"}</td>
              <td class="text-right px-2 font-bold">${Ve}</td>
              <td class="font-bold text-center" style="color:${Te.color}">${Te.label}</td>
            </tr>
          `}),L+=`
          <div class="sudan-cert-portrait" style="background-color:${l.bg};color:${l.text}">
            <div class="sudan-outer-border" style="border-color:${l.border}">
              <div class="sudan-inner-border" style="border-color:${l.border}">
                
                <div class="sudan-header-grid">
                  <div class="sudan-header-side text-center" style="width:140px;height:140px;min-width:140px;min-height:140px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:6px 5px;gap:2px;box-sizing:border-box;border:1.5px solid ${l.border};border-radius:6px;background:#fff;">
                    <p class="font-bold text-[10px]" style="line-height:1.4;margin:0;">جمهورية السودان</p>
                    <p class="font-bold text-[10px]" style="line-height:1.4;margin:0;">وزارة التربية والتعليم</p>
                    <p class="font-bold text-[9px]" style="line-height:1.4;margin:0;">${Y||"ولاية الخرطوم"}</p>
                    <p class="font-bold text-[9px]" style="line-height:1.4;margin:0;">إدارة التعليم الخاص</p>
                    ${V?`<p class="font-bold text-[8px] text-stone-600" style="line-height:1.3;margin:0;">${V}</p>`:""}
                  </div>

                  <div class="sudan-header-side text-center" style="width:140px;height:140px;min-width:140px;min-height:140px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:6px;box-sizing:border-box;border:1.5px solid ${l.border};border-radius:6px;background:#fff;">
                    ${N?`<img src="${N}" style="width:100%;height:100%;object-fit:contain;max-width:100%;max-height:100%;"/>`:`<div class="w-full h-full border border-dashed rounded flex items-center justify-center text-[9px] font-bold" style="border-color:${l.border}">شعار المدرسة</div>`}
                  </div>
                </div>

                <div class="sudan-header-center text-center" style="grid-column:1/-1">
                  <div class="bismillah text-xs font-bold">بسم الله الرحمن الرحيم</div>
                  <svg viewBox="0 0 100 80" width="50" height="40" style="display:inline-block;vertical-align:middle;margin:0 6px">
                    <polygon points="50,5 61,35 95,35 67,55 78,85 50,65 22,85 33,55 5,35 39,35" fill="#c8a951" stroke="#9a7d2e" stroke-width="2"/>
                    <circle cx="50" cy="46" r="14" fill="none" stroke="#9a7d2e" stroke-width="1.5"/>
                    <text x="50" y="50" text-anchor="middle" font-size="8" font-weight="bold" fill="#5c4a1e">م</text>
                  </svg>
                  <h1 class="sudan-school-name text-xl font-black" style="color:${l.border}">${y}</h1>
                  <p class="font-bold text-[11px]">${K||"المرحلة الابتدائية والمتوسطة والثانوية (بنين - بنات)"}</p>
                  <div class="sudan-cert-title-badge" style="background-color:${l.headerBg};border-color:${l.border}">
                    <span class="font-black text-xs">كـشـف در جـا ت ا مـتـحـا ن ${u}</span>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-2 mt-2 text-[10px] border-t border-stone-300 pt-1">
                  <p class="text-right"><span class="font-bold">رقم الجلوس:</span> <span class="font-mono font-bold">${a.student_id||a.id||"1024"}</span></p>
                  <p class="text-left"><span class="font-bold">العام الدراسي:</span> <span class="font-mono font-bold">${D||"2025 / 2026م"}</span></p>
                </div>

                <div class="sudan-student-info-box" style="border-color:${l.border};background-color:${l.headerBg}">
                  <div class="grid grid-cols-4 gap-2 text-xs">
                    <div><span class="font-bold">اسم التلميـذ: </span><span class="font-black text-sm">${a.full_name||a.name}</span></div>
                    <div><span class="font-bold">الصـف الدراسي: </span><span class="font-bold">${a.grade||"الثالث المتوسط"}</span></div>
                    <div><span class="font-bold">الشعبـة / الفصل: </span><span class="font-bold">${a.section||"أ"}</span></div>
                    <div><span class="font-bold">التقدير العام: </span><span class="font-black" style="color:${Q.color}">${Q.label} (${O}%)</span></div>
                  </div>
                </div>

                <div class="sudan-table-container">
                  <table class="sudan-subjects-table" style="border-color:${l.border}">
                    <thead>
                      <tr style="background-color:${l.headerBg}">
                        <th className="w-8">#</th>
                        <th class="text-right px-2">المـــادة الدراســـية</th>
                        <th class="w-20">النهاية الكبرى</th>
                        <th class="w-20">النهاية الصغرى</th>
                        <th class="w-20">أعمال السنة</th>
                        <th class="w-24">الامتحان التحريري</th>
                        <th class="w-24">الدرجة المحصلة</th>
                        <th class="text-right px-2">تفقيط درجة المادة</th>
                        <th class="w-20">التقدير</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${B}
                      <tr class="sudan-total-row" style="background-color:${l.headerBg}">
                        <td colSpan="2" class="font-black text-right px-3 text-xs">المجموع الكلي والنتيجة العامة</td>
                        <td class="font-mono font-black text-center">${de}</td>
                        <td class="font-mono font-black text-center">${Me}</td>
                        <td colSpan="2" class="font-bold text-center">النسبة المئوية: <span class="font-mono font-black text-sm">${O}%</span></td>
                        <td class="font-mono font-black text-center text-base">${I.length>0?ne:"—"}</td>
                        <td class="font-bold text-right px-2" style="color:${Q.color}">${Q.status}</td>
                        <td class="font-black text-center" style="color:${Q.color}">${Q.label}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div class="sudan-tafqeet-bar flex items-center justify-between p-2 rounded-lg my-1.5 border" style="border-color:${l.border};background-color:${l.headerBg}">
                  <div><span class="font-bold text-xs">المجموع العام بالحروف العربية: </span><span class="font-black text-sm">${Pe}</span></div>
                  <div class="text-xs font-bold"><span>درجة النجاح العامة: </span><span class="font-mono">50% فما فوق</span></div>
                </div>

                <div class="grid grid-cols-2 gap-3 my-1">
                  <div class="space-y-1">
                    <p class="font-bold text-xs">سجل الحضور والمواظبة والتلميذ:</p>
                    <table class="sudan-mini-table" style="border-color:${l.border}">
                      <thead>
                        <tr style="background-color:${l.headerBg}">
                          <th>عدد أيام السنة</th><th>أيام الغياب</th><th>بعذر مقبول</th><th>بدون عذر</th><th>المواظبة والسلوك</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td class="font-mono text-center">180</td>
                          <td class="font-mono font-bold text-center">${w}</td>
                          <td class="font-mono text-center">${Math.min(w,2)}</td>
                          <td class="font-mono text-center">${Math.max(0,w-2)}</td>
                          <td class="font-bold text-center text-emerald-700">ممتاز</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div class="sudan-remarks-card border rounded-lg p-2 flex flex-col justify-between" style="border-color:${l.border}">
                    <div>
                      <p class="font-bold text-xs">توصيات مرشد الصف ولجنة الكنترول:</p>
                      <p class="text-xs mt-1 leading-snug">${I.length>0?O>=85?"تلميذ متميز ومجتهد خلقاً وأكاديمياً. ينصح بمواصلة الاجتهاد والتفوق.":"أداء جيد نوصي بمواصلة المتابعة المنزلية الدورية لضمان الاستمرار.":"جاري استكمال رصد باقي المواد من قبل الكنترول."}</p>
                    </div>
                    <p class="text-[10px] font-bold mt-1">تاريخ استئناف الدراسة للفترة القادمة: 01 / 09 / 2026م</p>
                  </div>
                </div>

                <div class="sudan-signatures-bar flex items-center justify-between pt-3 mt-1 border-t" style="border-color:${l.border}">
                  <div class="text-center space-y-3 w-1/4"><p class="font-bold text-xs">مرشد الصف</p><p class="font-bold text-xs border-b border-black pb-1 w-28 mx-auto">........................</p></div>
                  <div class="text-center space-y-3 w-1/4"><p class="font-bold text-xs">رئيس لجنة الامتحانات</p><p class="font-bold text-xs border-b border-black pb-1 w-28 mx-auto">........................</p></div>
                  <div class="flex items-center justify-center w-1/4">
                    <span class="font-black text-sm" style="color:#1c1917">الختم</span>
                  </div>
                  <div class="text-center space-y-3 w-1/4"><p class="font-bold text-xs">مدير المدرسة</p><p class="font-black text-xs">${T}</p></div>
                </div>

                <div class="sudan-footer-notice text-center font-bold text-[10px] pt-1">
                  ( تــنــبــيــه : أي   كــشــط   أ و   تــعــد يــل   أ و   شــطــب   يــلــغــي   هــذ ه   ا لــشــهــا د ة   تــمــا مــاً )
                </div>

              </div>
            </div>
          </div>
        `}else{let B="",E="",ie="",U="";f.forEach(F=>{const ce=F.has_grade&&F.score!==null;B+=`<th style="border-color:${l.border}">${F.subject_name}</th>`,E+=`<td class="font-mono" style="border-color:${l.border}">${F.max_score||100}</td>`,ie+=`<td class="font-mono" style="border-color:${l.border}">${Math.round((F.max_score||100)/2)}</td>`,U+=`<td class="font-mono font-bold text-sm" style="border-color:${l.border}">${ce?F.score:'<span style="color:#9ca3af;font-size:10px">غ/م</span>'}</td>`}),L+=`
          <div class="pro-cert-page-landscape" style="background-color:${l.bg};color:${l.text}">
            <div class="pro-marksheet-border" style="border-color:${l.border}">
              <div class="marksheet-inner-flex">
                <div class="pro-header-grid">
                  <div class="header-box-side flex flex-col items-center justify-center text-center overflow-hidden" style="border-color:${l.border};width:140px;height:140px;min-width:140px;min-height:140px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:6px 5px;gap:1px;box-sizing:border-box;overflow:hidden;">
                    <p class="font-bold text-[10px]" style="line-height:1.4;margin:0;">جمهورية السودان</p>
                    <p class="font-bold text-[9px]" style="line-height:1.4;margin:0;">${Y||"ولاية الخرطوم"}</p>
                    <p class="font-bold text-[9px]" style="line-height:1.4;margin:0;">وزارة التربية والتعليم</p>
                    <p class="font-bold text-[8px]" style="line-height:1.3;margin:0;">التعليم الخاص</p>
                  </div>
                  <div class="header-box-center text-center">
                    <div class="bismillah-calligraphy text-sm font-bold">بسم الله الرحمن الرحيم</div>
                    <h1 class="pro-school-title text-2xl font-black my-0.5" style="color:${l.border}">${y}</h1>
                    <p class="font-bold text-xs tracking-wide">${K||"إبتدائي ومتوسط وثانوي (بنين - بنات)"}</p>
                  </div>
                  <div class="header-box-side flex items-center justify-center overflow-hidden" style="border-color:${l.border};width:140px;height:140px;min-width:140px;min-height:140px;padding:6px;box-sizing:border-box;overflow:hidden;">
                    ${N?`<img src="${N}" style="width:100%;height:100%;object-fit:contain;max-width:100%;max-height:100%;" />`:`<div style="width:100%;height:100%;border:1.5px dashed ${l.border};border-radius:8px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:9px;font-weight:800;">شعار المدرسة</div>`}
                  </div>
                </div>

                <div class="pro-meta-bar" style="border-color:${l.border}">
                  <div class="meta-left space-y-1">
                    <p><span class="lbl font-bold">نتيجة الامتحان للفترة :</span> <span class="val">${u}</span></p>
                    <p><span class="lbl font-bold">العام الدراســـــــــــي :</span> <span class="val font-mono">${D||"2025/2026م"}</span></p>
                    <p><span class="lbl font-bold">الاســــــــــــــــــــــم :</span> <span class="val font-bold text-sm">${a.full_name||a.name}</span></p>
                  </div>
                  <div class="meta-right space-y-1 text-left">
                    <p><span class="lbl font-bold">الصــــــــــف :</span> <span class="val font-bold">${a.grade||"الثالث المتوسط"}</span></p>
                    <p><span class="lbl font-bold">التقــديـــر :</span> <span class="val font-bold" style="color:${Q.color}">${Q.label} (${O}%)</span></p>
                  </div>
                </div>

                <div class="pro-table-wrapper">
                  <table class="pro-horizontal-table" style="border-color:${l.border}">
                    <thead><tr style="background-color:${l.headerBg}"><th class="th-label-side" style="border-color:${l.border}">الـمـواد</th>${B}<th class="th-total-col" style="border-color:${l.border}">الـمـجـمـوع</th></tr></thead>
                    <tbody>
                      <tr><td class="td-label-side" style="border-color:${l.border}">الـقـصــــــوى</td>${E}<td class="font-mono font-bold td-total-col" style="border-color:${l.border}">${de}</td></tr>
                      <tr><td class="td-label-side" style="border-color:${l.border}">الـصـغــــــرى</td>${ie}<td class="font-mono font-bold td-total-col" style="border-color:${l.border}">${Me}</td></tr>
                      <tr class="tr-scores-row"><td class="td-label-side font-bold" style="border-color:${l.border}">درجات التلميذ</td>${U}<td class="font-mono font-black text-base td-total-col" style="border-color:${l.border}">${I.length>0?ne:"—"}</td></tr>
                    </tbody>
                  </table>
                </div>

                <div class="pro-bottom-grid">
                  <div class="left-col space-y-2">
                    <table class="absence-mini-table" style="border-color:${l.border}">
                      <thead><tr style="background-color:${l.headerBg}"><th style="border-color:${l.border}">عدد أيام السنة</th><th style="border-color:${l.border}">عدد أيام الغياب</th><th style="border-color:${l.border}">بعذر مقبول</th><th style="border-color:${l.border}">بدون عذر</th></tr></thead>
                      <tbody><tr><td class="font-mono" style="border-color:${l.border}">180</td><td class="font-mono font-bold" style="border-color:${l.border}">${w}</td><td class="font-mono" style="border-color:${l.border}">${Math.min(w,2)}</td><td class="font-mono" style="border-color:${l.border}">${Math.max(0,w-2)}</td></tr></tbody>
                    </table>
                    <div class="advisor-remarks-box" style="border-color:${l.border}">
                      <p class="font-bold text-xs">ملاحظات مرشد الصف :</p>
                      <p class="text-xs mt-1 leading-relaxed">${I.length>0?O>=85?"تلميذ منضبط وممتاز أكاديمياً وخلقياً. نتمنى له مزيداً من التقدم والاجتهاد.":"أداء جيد نوصي بمواصلة الاجتهاد والمتابعة الدورية.":"جاري استكمال رصد باقي المواد."}</p>
                      <div class="advisor-sig-row flex justify-between text-xs mt-2"><span>التوقيع :</span><span class="border-b border-black w-28 text-center font-bold">مرشد الصف</span></div>
                    </div>
                  </div>

                  <div class="details-col space-y-1.5">
                    <p class="detail-line"><span class="lbl font-bold">المجمـوع بالحــروف :</span> <span class="val font-bold">${Pe}</span></p>
                    <p class="detail-line"><span class="lbl font-bold">درجــة النـجــــــــاح :</span> <span class="val text-[11px]">أي مادة = 50% من الدرجة الكاملة (نصف الدرجة الكاملة)</span></p>
                    <p class="detail-line"><span class="lbl font-bold">إسم مدير المدرسة :</span> <span class="val font-bold">${T}</span></p>
                    <p class="detail-line"><span class="lbl font-bold">تاريخ إصدار النتيجة :</span> <span class="val font-mono">${new Date().toLocaleDateString("ar-SA")}م</span></p>
                    <div style="display:flex;align-items:center;justify-content:center"><span style="font-weight:900;font-size:14px;color:#1c1917">الختم</span></div>
                  </div>
                </div>

                <div class="pro-footer-warning text-center font-bold text-xs pt-1">(أ ي   كـشـط   أ و   تـعـد يـل   يـلـغـي   هـذ ه   ا لـشـهـا د ة)</div>
              </div>
            </div>
          </div>`,m==="both"&&(L+=`
            <div class="pro-cert-page-landscape back-cover-page" style="background-color:${l.bg};color:${l.text};font-family:'Cairo', sans-serif" dir="rtl">
              <div class="pro-cover-grid" style="gap:6mm">
                <div class="pro-rounded-panel" style="border:1px solid ${l.border};background:#ffffff;border-radius:20px;box-shadow:0 4px 24px rgba(0,0,0,0.04)">
                  <div class="panel-inner flex flex-col h-full p-6 justify-between" style="font-family:'Cairo', sans-serif">
                    <div style="text-align:center"><div style="display:inline-flex;align-items:center;gap:8px;background:${l.border};color:#fff;border-radius:9999px;padding:6px 20px;box-shadow:0 2px 8px rgba(0,0,0,0.12)"><span style="height:6px;width:6px;border-radius:9999px;background:rgba(255,255,255,0.8)"></span><span style="font-weight:900;font-size:11px;letter-spacing:0.02em">ابنتنا / ابننا التلميذ</span><span style="height:6px;width:6px;border-radius:9999px;background:rgba(255,255,255,0.8)"></span></div></div>
                    <div style="display:flex;flex-direction:column;gap:10px;padding:12px 0">
                      <div style="display:flex;align-items:flex-start;gap:10px;text-align:right"><span style="height:6px;width:6px;border-radius:9999px;background:#10b981;margin-top:7px;flex-shrink:0"></span><span style="font-size:11px;font-weight:600;line-height:1.6;color:#44403c;flex:1">عوّد ابنك على الصدق والصلاة وإكرام الآخرين.</span></div>
                      <div style="display:flex;align-items:flex-start;gap:10px;text-align:right"><span style="height:6px;width:6px;border-radius:9999px;background:#10b981;margin-top:7px;flex-shrink:0"></span><span style="font-size:11px;font-weight:600;line-height:1.6;color:#44403c;flex:1">تأكد من صداقته لأصدقاء أخيار.</span></div>
                      <div style="display:flex;align-items:flex-start;gap:10px;text-align:right"><span style="height:6px;width:6px;border-radius:9999px;background:#10b981;margin-top:7px;flex-shrink:0"></span><span style="font-size:11px;font-weight:600;line-height:1.6;color:#44403c;flex:1">زيارة المدرسة مهمة لأنها تكمل دور المدرسة العلمية والتربوية.</span></div>
                      <div style="display:flex;align-items:flex-start;gap:10px;text-align:right"><span style="height:6px;width:6px;border-radius:9999px;background:#10b981;margin-top:7px;flex-shrink:0"></span><span style="font-size:11px;font-weight:600;line-height:1.6;color:#44403c;flex:1">حافظ على صلواتك وداوم على قراءة القرآن.</span></div>
                      <div style="display:flex;align-items:flex-start;gap:10px;text-align:right"><span style="height:6px;width:6px;border-radius:9999px;background:#10b981;margin-top:7px;flex-shrink:0"></span><span style="font-size:11px;font-weight:600;line-height:1.6;color:#44403c;flex:1">اجتهد في دراستك لتنل مستقبلًا مشرقًا.</span></div>
                      <div style="display:flex;align-items:flex-start;gap:10px;text-align:right"><span style="height:6px;width:6px;border-radius:9999px;background:#10b981;margin-top:7px;flex-shrink:0"></span><span style="font-size:11px;font-weight:600;line-height:1.6;color:#44403c;flex:1">احترام المعلم واجب.</span></div>
                    </div>
                    <div style="border:1px solid #fde68a;background:#fefce8;border-radius:16px;padding:12px 16px;text-align:center"><span style="font-weight:900;font-size:11px;color:#92400e;letter-spacing:0.02em">“ كل المعلم أن يكون رسولًا ”</span></div>
                    <div style="padding-top:12px">
                      <div style="text-align:center;margin-bottom:10px"><span style="display:inline-block;background:#fff;border:2px solid ${l.border};border-radius:9999px;padding:4px 20px;font-size:10px;font-weight:900;letter-spacing:0.1em">التقدير</span></div>
                      <div style="display:flex;flex-direction:column;gap:6px">
                        <div style="display:flex;align-items:center;justify-content:space-between;background:#fafaf9;border-radius:12px;padding:6px 12px;border:1px solid #f5f5f4"><span style="font-size:10.5px;font-weight:700;color:#57534e">100% → 80%</span><span style="display:flex;align-items:center;gap:8px"><span style="font-size:11px;font-weight:900;color:#1c1917">ممتاز</span><span style="height:8px;width:8px;border-radius:9999px;background:#10b981"></span></span></div>
                        <div style="display:flex;align-items:center;justify-content:space-between;background:#fafaf9;border-radius:12px;padding:6px 12px;border:1px solid #f5f5f4"><span style="font-size:10.5px;font-weight:700;color:#57534e">80% → 75%</span><span style="display:flex;align-items:center;gap:8px"><span style="font-size:11px;font-weight:900;color:#1c1917">جيد جدًا</span><span style="height:8px;width:8px;border-radius:9999px;background:#0ea5e9"></span></span></div>
                        <div style="display:flex;align-items:center;justify-content:space-between;background:#fafaf9;border-radius:12px;padding:6px 12px;border:1px solid #f5f5f4"><span style="font-size:10.5px;font-weight:700;color:#57534e">75% → 60%</span><span style="display:flex;align-items:center;gap:8px"><span style="font-size:11px;font-weight:900;color:#1c1917">جيد</span><span style="height:8px;width:8px;border-radius:9999px;background:#f59e0b"></span></span></div>
                        <div style="display:flex;align-items:center;justify-content:space-between;background:#fafaf9;border-radius:12px;padding:6px 12px;border:1px solid #f5f5f4"><span style="font-size:10.5px;font-weight:700;color:#57534e">60% → 50%</span><span style="display:flex;align-items:center;gap:8px"><span style="font-size:11px;font-weight:900;color:#1c1917">مقبول</span><span style="height:8px;width:8px;border-radius:9999px;background:#f97316"></span></span></div>
                        <div style="display:flex;align-items:center;justify-content:space-between;background:#fafaf9;border-radius:12px;padding:6px 12px;border:1px solid #f5f5f4"><span style="font-size:10.5px;font-weight:700;color:#57534e">< 50%</span><span style="display:flex;align-items:center;gap:8px"><span style="font-size:11px;font-weight:900;color:#1c1917">ضعيف</span><span style="height:8px;width:8px;border-radius:9999px;background:#ef4444"></span></span></div>
                      </div>
                    </div>
                  </div>
                </div>
                <div class="pro-rounded-panel" style="border:1px solid ${l.border};background:#ffffff;border-radius:20px;box-shadow:0 4px 24px rgba(0,0,0,0.04)">
                  <div class="panel-inner flex flex-col h-full items-center text-center p-6 justify-between" style="font-family:'Cairo', sans-serif">
                    <div style="width:100%;text-align:center">
                      <div style="display:flex;justify-content:center;margin-bottom:12px">
                        ${N?`<div style="height:64px;width:64px;border-radius:16px;background:#fff;border:1px solid ${l.border};box-shadow:0 2px 8px rgba(0,0,0,0.06);padding:6px;display:flex;align-items:center;justify-content:center"><img src="${N}" alt="شعار المدرسة" style="height:100%;width:100%;object-fit:contain" /></div>`:'<div style="height:56px;width:56px;border-radius:16px;background:linear-gradient(135deg,#1c1917,#44403c);display:flex;align-items:center;justify-content:center;color:#fff;box-shadow:0 4px 12px rgba(0,0,0,0.15)">✦</div>'}
                      </div>
                      <p style="font-weight:700;font-size:10px;letter-spacing:0.14em;color:#a8a29e;text-transform:uppercase">${Y||"ولاية الخرطوم – محلية الشهداء وسوبا"}</p>
                      <p style="font-weight:700;font-size:10px;color:#78716c;margin-top:2px">وزارة التربية والتعليم</p>
                      <h2 style="font-weight:900;font-size:17px;line-height:1.6;color:${l.border};margin-top:10px;font-family:'Cairo', sans-serif">${y}</h2>
                      <p style="font-weight:600;font-size:11px;color:#78716c;margin-top:4px;letter-spacing:0.02em">${K||"الإبتدائية والمتوسطة والثانوية — بنين / بنات"}</p>
                      <div style="height:1px;background:#f5f5f4;margin:16px auto;width:60%"></div>
                    </div>
                    <div style="width:100%">
                      <div style="margin:0 auto;width:82%;border-radius:9999px;border:2px solid ${l.border};background:#fff;padding:10px 16px;text-align:center"><span style="font-weight:900;font-size:11px;letter-spacing:0.16em;color:#1c1917">نتيجة الفترة الدراسية</span></div>
                    </div>
                    <div style="width:100%;display:flex;flex-direction:column;gap:12px;margin-top:16px">
                      <div style="display:flex;align-items:center;gap:12px;background:#fafaf9;border-radius:12px;padding:10px 14px;border:1px solid #f5f5f4"><span style="font-weight:700;font-size:10px;color:#78716c;flex-shrink:0;width:92px;text-align:right">اسم التلميذ / الطالب</span><span style="flex:1;font-weight:700;font-size:12px;color:${l.border};text-align:center">${a.full_name||a.name}</span></div>
                      <div style="display:flex;align-items:center;gap:12px;background:#fafaf9;border-radius:12px;padding:10px 14px;border:1px solid #f5f5f4"><span style="font-weight:700;font-size:10px;color:#78716c;flex-shrink:0;width:92px;text-align:right">الصف</span><span style="flex:1;font-weight:700;font-size:12px;color:${l.border};text-align:center">${a.grade||""}</span></div>
                      <div style="display:flex;align-items:center;gap:12px;background:${l.border};border-radius:12px;padding:12px 14px;color:#fff;box-shadow:0 4px 12px rgba(0,0,0,0.12)"><span style="font-weight:700;font-size:10px;color:rgba(255,255,255,0.7);flex-shrink:0;width:92px;text-align:right">النسبة المئوية</span><span style="flex:1;font-weight:900;font-size:14px;text-align:center;letter-spacing:0.05em">${O!=null?O+"%":"—"}</span></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>`)}});const A=$==="portrait"?"@page { size: A4 portrait; margin: 0; }":"@page { size: A4 landscape; margin: 0; }",oe=window.open("","_blank");oe.document.write(`<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="UTF-8"/>
<title>شهادات النتائج المدرسية الرسمية - ${y}</title>
<style>
${ut}
${A}
${jt}
</style>
</head>
<body>
${L}
 <script>
  function doPrint(){ setTimeout(function(){ window.print(); }, 300); }
  window.onload = function(){
    var imgs = document.images;
    if(!imgs || imgs.length===0){ doPrint(); return; }
    var loaded = 0;
    var total = imgs.length;
    function check(){ loaded++; if(loaded>=total) doPrint(); }
    for(var i=0;i<total;i++){
      if(imgs[i].complete) check();
      else { imgs[i].onload = check; imgs[i].onerror = check; }
    }
    setTimeout(doPrint, 1200);
  };
<\/script>
</body></html>`),oe.document.close()},Ye=Ge||Re||qe,Le=c!=="all"?ue[c]:t?"الفصل الأول":"Term 1",me="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all border-2 border-stone-200 bg-white text-stone-800 hover:bg-stone-50 cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed",ye="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer shadow-lg shadow-emerald-700/20 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed";return e.jsxs("div",{className:"space-y-6 pb-20",dir:t?"rtl":"ltr",children:[e.jsx(ht,{title:t?"طباعة النتائج":"Print Results",subtitle:t?"طباعة شهادات نتائج الطلاب حسب المعايير المعتمدة بالسودان، مع إمكانية التخصيص الكامل للشعار والختم والألوان":"Print official student certificates according to Sudanese standards with full branding control",children:e.jsxs("div",{className:"flex gap-3 items-center",children:[e.jsxs("a",{href:"/grades",className:`${me} h-10 px-4 text-xs`,children:[e.jsx(tt,{size:16}),e.jsx("span",{children:t?"رصد الدرجات":"Enter Grades"})]}),e.jsxs("button",{onClick:()=>be(),className:`${ye} h-11 px-6 text-sm font-bold`,children:[e.jsx(fe,{size:18}),e.jsx("span",{children:b.length>0?t?`طباعة شهادات الطلاب المحددون (${b.length})`:`Print Selected (${b.length})`:t?`طباعة نتائج الصف كاملاً (${g.length})`:`Print All Filtered (${g.length})`})]})]})}),e.jsxs(Be,{className:"p-6 bg-white border border-stone-200/80 shadow-sm rounded-3xl space-y-6",children:[e.jsxs("div",{className:"flex items-center justify-between border-b border-stone-100 pb-4",children:[e.jsxs("div",{className:"flex items-center gap-2.5",children:[e.jsx("div",{className:"h-9 w-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold",children:e.jsx(st,{size:18})}),e.jsxs("div",{children:[e.jsx("h3",{className:"font-bold text-stone-900 text-sm",children:t?"أدوات تخصيص وتصميم الشهادة السودانية":"Sudanese Certificate Customization"}),e.jsx("p",{className:"text-xs text-stone-400",children:t?"تعديل اسم المدرسة، رفع الشعار، اختيار نمط الشهادة والوان الهوية":"Customize school name, logo, certificate orientation and theme"})]})]}),e.jsxs("button",{onClick:()=>ge.mutate(),disabled:ge.isPending,className:`${me} h-9 px-4 text-xs font-bold text-emerald-700 border-emerald-200 hover:bg-emerald-50`,children:[e.jsx(lt,{size:14}),e.jsx("span",{children:ge.isPending?t?"جاري الحفظ...":"Saving...":t?"حفظ الإعدادات كافتراضية":"Save Defaults"})]})]}),e.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-6",children:[e.jsxs("div",{className:"space-y-2",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"نمط ونموذج الشهادة *":"Certificate Layout *"}),e.jsxs("div",{className:"grid grid-cols-2 gap-2",children:[e.jsxs("button",{onClick:()=>_("portrait"),className:`h-11 px-3 rounded-xl border text-sm font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${$==="portrait"?"border-emerald-700 bg-emerald-50 text-emerald-950 shadow-sm":"border-stone-200 bg-white text-stone-600 hover:bg-stone-50"}`,children:[e.jsx(rt,{size:16}),e.jsx("span",{children:"عمودي"})]}),e.jsxs("button",{onClick:()=>_("landscape"),className:`h-11 px-3 rounded-xl border text-sm font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${$==="landscape"?"border-emerald-700 bg-emerald-50 text-emerald-950 shadow-sm":"border-stone-200 bg-white text-stone-600 hover:bg-stone-50"}`,children:[e.jsx(at,{size:16}),e.jsx("span",{children:"أفقي"})]})]})]}),e.jsxs("div",{className:"space-y-4 md:col-span-2",children:[e.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-3",children:[e.jsxs("div",{className:"flex flex-col gap-1.5",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"اسم المدرسة الرسمي *":"Official School Name *"}),e.jsx(ee,{value:z,onChange:s=>te(s.target.value),placeholder:t?"أدخل اسم المدرسة الرسمي":"Enter official school name",className:"h-10 rounded-xl border-stone-200 text-xs font-bold bg-stone-50/50 placeholder:text-stone-400 placeholder:font-normal"})]}),e.jsxs("div",{className:"flex flex-col gap-1.5",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"اسم مدير المدرسة *":"School Principal Name *"}),e.jsx(ee,{value:X,onChange:s=>he(s.target.value),placeholder:t?"أدخل اسم مدير المدرسة":"Enter principal name",className:"h-10 rounded-xl border-stone-200 text-xs font-bold bg-stone-50/50 placeholder:text-stone-400 placeholder:font-normal"})]})]}),e.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-3",children:[e.jsxs("div",{className:"flex flex-col gap-1.5",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"ولاية ومحلية المدرسة":"Government Locality"}),e.jsx(ee,{value:Y,onChange:s=>Ce(s.target.value),placeholder:t?"أدخل الولاية والمحلية":"Enter state and locality",className:"h-10 rounded-xl border-stone-200 text-xs font-bold bg-stone-50/50 placeholder:text-stone-400 placeholder:font-normal"})]}),e.jsxs("div",{className:"flex flex-col gap-1.5",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"العام الدراسي *":"Academic Year *"}),e.jsx(ee,{value:D,onChange:s=>ke(s.target.value),placeholder:t?"أدخل العام الدراسي":"Enter academic year",className:"h-10 rounded-xl border-stone-200 text-xs font-bold bg-stone-50/50 placeholder:text-stone-400 placeholder:font-normal"})]})]}),e.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-3",children:[e.jsxs("div",{className:"flex flex-col gap-1.5",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"مرحلة التعليم":"School Stage"}),e.jsx(ee,{value:K,onChange:s=>$e(s.target.value),placeholder:t?"أدخل مرحلة التعليم":"Enter school stage",className:"h-10 rounded-xl border-stone-200 text-xs font-bold bg-stone-50/50 placeholder:text-stone-400 placeholder:font-normal"})]}),e.jsxs("div",{className:"flex flex-col gap-1.5",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"هاتف المدرسة":"School Phone"}),e.jsx(ee,{value:V,onChange:s=>Se(s.target.value),placeholder:t?"أدخل هاتف المدرسة":"Enter phone number",className:"h-10 rounded-xl border-stone-200 text-xs font-bold bg-stone-50/50 placeholder:text-stone-400 placeholder:font-normal"})]})]})]}),e.jsxs("div",{className:"space-y-2",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"شعار المدرسة بالشهادة":"School Logo"}),e.jsxs("div",{className:"flex items-center gap-3 bg-stone-50 p-2.5 rounded-2xl border border-stone-100",children:[W?e.jsx("img",{src:W,alt:"Logo",className:"h-12 w-12 object-contain rounded-xl border border-stone-200 bg-white p-1"}):e.jsx("div",{className:"h-12 w-12 rounded-xl border-2 border-dashed border-stone-300 bg-white flex items-center justify-center text-stone-400 font-bold text-[9px] text-center p-1",children:"بلا شعار"}),e.jsxs("div",{className:"flex-1 space-y-1",children:[e.jsxs("label",{htmlFor:"field-printresults-input-4",className:`${me} h-8 px-2 text-[11px] w-full cursor-pointer`,children:[e.jsx(ot,{size:12}),e.jsx("span",{children:t?"تغيير الشعار...":"Upload Logo"}),e.jsx("input",{id:"field-printresults-input-4",name:"input_4","aria-label":"input 4",type:"file",accept:"image/*",className:"hidden",onChange:Oe})]}),W&&e.jsx("button",{onClick:()=>le(""),className:"text-[10px] text-rose-500 font-bold hover:underline block",children:t?"إزالة الشعار":"Remove Logo"})]})]})]})]}),e.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-stone-100 pt-4",children:[e.jsxs("div",{className:"flex flex-col gap-1.5 md:col-span-2",children:[e.jsx("label",{className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"لون وثيم الشهادة":"Certificate Color Theme"}),e.jsx("div",{className:"grid grid-cols-2 md:grid-cols-4 gap-2",children:Ne.map(s=>e.jsxs("button",{onClick:()=>i(s.id),className:`h-9 px-3 rounded-xl border text-xs font-bold flex items-center justify-between transition-all cursor-pointer ${H===s.id?"border-emerald-700 bg-emerald-50 text-emerald-950 shadow-sm":"border-stone-200 bg-white text-stone-600 hover:bg-stone-50"}`,children:[e.jsxs("span",{className:"flex items-center gap-1.5",children:[e.jsx("span",{className:"h-3 w-3 rounded-full border border-black/20",style:{backgroundColor:s.bg}}),s.name.split(" ")[0]]}),H===s.id&&e.jsx(nt,{size:14,className:"text-emerald-700"})]},s.id))})]}),e.jsxs("div",{className:"flex flex-col gap-1.5",children:[e.jsx("label",{htmlFor:"field-printresults-select-3",className:"text-xs font-bold text-stone-400 uppercase tracking-widest",children:t?"أوجه الطباعة":"Print Sides"}),e.jsxs("select",{id:"field-printresults-select-3",name:"select_3","aria-label":"select 3",value:m,onChange:s=>R(s.target.value),className:"bg-stone-50 border border-stone-200 rounded-xl h-9 px-3 text-xs font-bold focus:outline-none cursor-pointer",dir:t?"rtl":"ltr",children:[e.jsx("option",{value:"front",children:t?"الوجه الأمامي فقط (شهادة النتيجة)":"Front Certificate Only"}),e.jsx("option",{value:"both",children:t?"الجهتان (الأمامي والغلاف الخلفي)":"Both Sides (With Cover Back)"})]})]})]})]}),e.jsxs(Be,{className:"p-6 bg-white border border-stone-200/80 shadow-sm rounded-3xl space-y-6",children:[e.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-4",children:[e.jsxs("div",{className:"relative md:col-span-2",children:[e.jsx(dt,{className:`absolute ${t?"right-3":"left-3"} top-1/2 -translate-y-1/2 text-stone-400`,size:16}),e.jsx(ee,{placeholder:t?"ابحث باسم الطالب أو الرقم المدرسي...":"Search student...",value:p,onChange:s=>G(s.target.value),className:`${t?"pr-10 pl-4":"pl-10 pr-4"} bg-stone-50/50 border-stone-200 rounded-xl h-11 text-xs`})]}),e.jsxs("select",{id:"field-printresults-select-2",name:"select_2","aria-label":"select 2",value:S,onChange:s=>{r(s.target.value),M([])},className:"bg-stone-50 border border-stone-200 rounded-xl h-11 px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600/20 cursor-pointer",dir:t?"rtl":"ltr",children:[e.jsx("option",{value:"all",children:t?"جميع الصفوف":"All Grades"}),Ue.map(s=>e.jsx("option",{value:s,children:t?`الصف ${s}`:`Grade ${s}`},s))]}),e.jsx("select",{id:"field-printresults-select-1",name:"select_1","aria-label":"select 1",value:c,onChange:s=>j(s.target.value),className:"bg-stone-50 border border-stone-200 rounded-xl h-11 px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600/20 cursor-pointer",dir:t?"rtl":"ltr",children:Object.entries(ue).map(([s,o])=>e.jsx("option",{value:s,children:o},s))})]}),e.jsxs("div",{className:"flex items-center justify-between border-t border-stone-100 pt-4 flex-wrap gap-3",children:[e.jsxs("div",{className:"flex items-center gap-3",children:[e.jsxs("button",{onClick:ze,className:`${me} h-9 px-4 text-xs font-bold`,children:[e.jsx(it,{size:14}),b.length===g.length&&g.length>0?t?"إلغاء تحديد الكل":"Deselect All":t?"تحديد جميع الطلاب":"Select All"]}),e.jsx("span",{className:"text-xs text-stone-500 font-bold",children:t?`${g.length} طالب في القائمة | ${b.length} محدد للطباعة الجماعية`:`${g.length} students | ${b.length} selected`})]}),e.jsx("div",{className:"flex items-center gap-2",children:e.jsxs("button",{onClick:()=>be(),className:`${ye} h-9 px-5 text-xs font-bold`,children:[e.jsx(fe,{size:15}),b.length>0?t?`طباعة شهادات الطلاب المحددون (${b.length})`:`Print Selected (${b.length})`:t?`طباعة جميع نتائج هذا الكشف (${g.length})`:`Print All Filtered (${g.length})`]})})]}),Ye?e.jsx("div",{className:"w-full py-16 text-center text-stone-500",children:e.jsxs("div",{className:"flex items-center justify-center gap-3",children:[e.jsx("div",{className:"animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-800"}),e.jsx("span",{children:t?"جاري تجميع درجات ومواد الطلاب وفق المنهج السوداني...":"Loading marksheets..."})]})}):g.length===0?e.jsxs("div",{className:"py-16 text-center text-stone-400 border border-dashed border-stone-100 rounded-3xl",children:[e.jsx(ct,{size:40,className:"opacity-20 mx-auto mb-2"}),e.jsx("p",{className:"font-bold text-base",children:t?"لا يوجد طلاب يطابقون معايير البحث":"No students found"})]}):e.jsx("div",{className:"overflow-x-auto rounded-2xl border border-stone-100",children:e.jsxs("table",{className:"w-full text-sm",children:[e.jsx("thead",{className:"bg-stone-50/70",children:e.jsxs("tr",{children:[e.jsx("th",{className:"py-3 px-4 text-center w-[50px]",children:e.jsx(Fe,{checked:b.length===g.length&&g.length>0,onCheckedChange:ze})}),e.jsx("th",{className:"py-3 px-4 text-start text-[10px] font-black uppercase tracking-widest text-stone-400",children:"#"}),e.jsx("th",{className:"py-3 px-4 text-start text-[10px] font-black uppercase tracking-widest text-stone-400",children:t?"اسم الطالب الرباعي":"Student Name"}),e.jsx("th",{className:"py-3 px-4 text-start text-[10px] font-black uppercase tracking-widest text-stone-400",children:t?"رقم الجلوس":"ID"}),e.jsx("th",{className:"py-3 px-4 text-center text-[10px] font-black uppercase tracking-widest text-stone-400",children:t?"الصف الدراسي":"Grade"}),e.jsx("th",{className:"py-3 px-4 text-center text-[10px] font-black uppercase tracking-widest text-stone-400",children:t?"المواد المرصودة":"Graded Subjects"}),e.jsx("th",{className:"py-3 px-4 text-center text-[10px] font-black uppercase tracking-widest text-stone-400",children:t?"المجموع والتقدير":"Total & Grade"}),e.jsx("th",{className:"py-3 px-4 text-center text-[10px] font-black uppercase tracking-widest text-stone-400 w-[150px]",children:t?"معاينة وطباعة":"Actions"})]})}),e.jsx("tbody",{children:g.map((s,o)=>{const u=ae(s),y=u.filter(a=>a.has_grade&&a.score!==null),N=b.includes(s.id),T=y.reduce((a,f)=>a+Number(f.score||0),0),L=u.reduce((a,f)=>a+Number(f.max_score||100),0),A=L>0?Math.round(T/L*100):0,oe=se(y.length>0?A:null);return e.jsxs("tr",{className:`border-t border-stone-50 hover:bg-stone-50/30 transition-colors ${N?"bg-emerald-50/40":""}`,children:[e.jsx("td",{className:"py-3 px-4 text-center",children:e.jsx(Fe,{checked:N,onCheckedChange:()=>He(s.id)})}),e.jsx("td",{className:"py-3 px-4 text-stone-400 font-mono text-xs",children:o+1}),e.jsx("td",{className:"py-3 px-4 font-bold text-stone-900 text-xs",children:s.full_name||s.name}),e.jsxs("td",{className:"py-3 px-4 font-mono text-stone-500 text-xs",children:["#",s.student_id||s.id]}),e.jsx("td",{className:"py-3 px-4 text-center",children:e.jsx(Ee,{className:"bg-stone-100 text-stone-700 border-none font-bold text-[10px] rounded-lg",children:s.grade||"—"})}),e.jsxs("td",{className:"py-3 px-4 text-center font-mono text-xs",children:[e.jsx("span",{className:"font-bold text-emerald-700",children:y.length})," / ",e.jsxs("span",{className:"text-stone-600",children:[u.length," مادة"]})]}),e.jsx("td",{className:"py-3 px-4 text-center",children:y.length>0?e.jsxs(Ee,{className:`border-none font-black text-[10px] rounded-lg ${A>=85?"bg-emerald-100 text-emerald-800":A>=80?"bg-sky-100 text-sky-800":A>=65?"bg-amber-100 text-amber-800":A>=50?"bg-orange-100 text-orange-800":"bg-rose-100 text-rose-800"}`,children:[T," / ",L," — ",oe.label," (",A,"%)"]}):e.jsx("span",{className:"text-stone-400 text-xs font-semibold",children:"قيد الرصد بالكنترول"})}),e.jsx("td",{className:"py-3 px-4 text-center",children:e.jsxs("div",{className:"flex items-center justify-center gap-1",children:[e.jsxs("button",{onClick:()=>Ke(s),className:"h-8 px-2.5 rounded-lg text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition-colors inline-flex items-center gap-1 cursor-pointer",children:[e.jsx(Ae,{size:13}),t?"معاينة":"Preview"]}),e.jsxs("button",{onClick:()=>be([s]),className:"h-8 px-2 rounded-lg text-xs font-bold text-stone-700 hover:bg-stone-100 transition-colors inline-flex items-center gap-1 cursor-pointer",title:t?"طباعة شهادة هذا الطالب فقط":"Print single",children:[e.jsx(fe,{size:13}),t?"طباعة":"Print"]})]})})]},s.id)})})]})})]}),C&&n&&e.jsx("div",{className:"fixed inset-0 z-50 flex items-start justify-center bg-black/80 backdrop-blur-sm overflow-y-auto py-4 no-print",onClick:()=>J(!1),children:e.jsxs("div",{className:"relative w-full mx-4",style:{maxWidth:$==="portrait"?"860px":"1060px"},onClick:s=>s.stopPropagation(),children:[e.jsxs("div",{className:"sticky top-0 z-10 bg-white rounded-2xl p-3 mb-3 flex items-center justify-between shadow-2xl border border-stone-200",children:[e.jsxs("div",{className:"flex items-center gap-2.5",children:[e.jsx("div",{className:"h-9 w-9 rounded-xl bg-emerald-100 flex items-center justify-center",children:e.jsx(Ae,{size:18,className:"text-emerald-700"})}),e.jsxs("div",{children:[e.jsx("h3",{className:"font-bold text-stone-900 text-sm leading-tight",children:n.full_name||n.name}),e.jsxs("p",{className:"text-[11px] text-stone-500",children:[n.grade||"—"," · ",z]})]})]}),e.jsxs("div",{className:"flex items-center gap-2",children:[e.jsxs("div",{className:"hidden sm:flex items-center gap-1 bg-stone-100 rounded-lg p-1",children:[e.jsx("button",{onClick:()=>_("portrait"),className:`h-7 px-2 rounded-md text-[11px] font-bold transition-all cursor-pointer ${$==="portrait"?"bg-white shadow text-emerald-800":"text-stone-500 hover:text-stone-700"}`,children:"عمودي"}),e.jsx("button",{onClick:()=>_("landscape"),className:`h-7 px-2 rounded-md text-[11px] font-bold transition-all cursor-pointer ${$==="landscape"?"bg-white shadow text-emerald-800":"text-stone-500 hover:text-stone-700"}`,children:"أفقي"})]}),e.jsxs("button",{onClick:()=>be([n]),className:`${ye} h-9 px-4 text-xs font-bold`,children:[e.jsx(fe,{size:14}),t?"طباعة الشهادة":"Print"]}),e.jsx("button",{onClick:()=>J(!1),className:"h-9 w-9 rounded-xl bg-stone-100 text-stone-600 hover:bg-stone-200 flex items-center justify-center cursor-pointer transition-colors font-bold text-lg",children:"✕"})]})]}),e.jsxs("div",{className:"bg-amber-50 border border-amber-200 rounded-xl px-4 py-2 mb-3 text-xs text-amber-800 font-bold flex items-center gap-2",children:[e.jsx("span",{children:"💡"}),e.jsx("span",{children:"أي تغيير في اسم المدرسة أو المدير أو لون الشهادة يظهر فوراً في المعاينة أدناه"})]}),e.jsxs("div",{className:"bg-stone-800 rounded-2xl p-3 shadow-2xl",children:[e.jsxs("div",{className:"flex items-center justify-between mb-2 px-1",children:[e.jsx("span",{className:"text-white text-[11px] font-bold opacity-80",children:$==="portrait"?"الشهادة السودانية الرسمية — A4 عمودي":"كشف الدرجات الأفقي — A4 landscape"}),e.jsx("span",{className:"text-stone-400 text-[10px]",children:"معاينة مُصغَّرة · للطباعة اضغط الزر أعلاه"})]}),$==="portrait"?e.jsx("div",{className:"bg-white rounded-xl overflow-hidden",children:e.jsx(we,{isLandscape:!1,children:e.jsx(mt,{student:n,items:ae(n),attendanceCount:je(n),schoolName:z||"مدارس الأستاذ سمير القرآنية الخاصة",schoolLogo:W||x?.school_logo||"",theme:l,termLabel:Le,principalName:X||"",govLocality:Y,academicYear:D,schoolStage:K,schoolPhone:V})})}):e.jsxs("div",{className:"space-y-3",children:[e.jsx("div",{className:"bg-white rounded-xl overflow-hidden",children:e.jsx(we,{isLandscape:!0,children:e.jsx(ft,{student:n,items:ae(n),attendanceCount:je(n),schoolName:z||"مدارس الأستاذ سمير القرآنية الخاصة",schoolLogo:W||x?.school_logo||"",theme:l,termLabel:Le,principalName:X||"",govLocality:Y,academicYear:D,schoolStage:K,phone:V})})}),m==="both"&&e.jsxs("div",{className:"bg-white rounded-xl overflow-hidden",children:[e.jsx("div",{className:"bg-stone-700 text-white text-[11px] font-bold px-3 py-1.5 text-center",children:"الوجه الخلفي — الغلاف والإرشادات"}),e.jsx(we,{isLandscape:!0,children:e.jsx(gt,{student:n,schoolName:z||x?.school_name_ar||"مدارس الأستاذ سمير القرآنية الخاصة",schoolLogo:W||x?.school_logo||"",theme:l,govLocality:Y,schoolStage:K,percentage:(()=>{const s=ae(n),o=s.filter(N=>N.has_grade&&N.score!==null);if(o.length===0)return null;const u=s.reduce((N,T)=>N+Number(T.max_score||100),0),y=o.reduce((N,T)=>N+Number(T.score||0),0);return u>0?Math.round(y/u*100):null})(),phone:V})})]})]})]})]})})]})}const ut="@import url('https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400;1,700&family=Noto+Naskh+Arabic:wght@400;500;600;700;800&display=swap');",jt=`* { margin: 0; padding: 0; box-sizing: border-box; }

body {
  font-family: 'Noto Naskh Arabic', 'Amiri', 'Traditional Arabic', serif;
  direction: rtl;
  background: #ffffff;
  color: #000000;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}

/* ── PORTRAIT CERTIFICATE STYLES ── */
.sudan-cert-portrait {
  width: 210mm;
  height: 297mm;
  min-height: 297mm;
  margin: 0 auto;
  padding: 6mm;
  box-sizing: border-box;
  page-break-after: always;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sudan-outer-border {
  border: 3px double #000;
  border-radius: 12px;
  padding: 4px;
  height: 100%;
}

.sudan-inner-border {
  border: 1.5px solid #000;
  border-radius: 8px;
  padding: 10px 14px;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.sudan-header-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  justify-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

/* دفع المربع الأيمن لليمين والأيسر لليسار - يحاكي الصورة */
.sudan-header-grid .sudan-header-side:first-child { justify-self: end; }
.sudan-header-grid .sudan-header-side:last-child { justify-self: start; }

.sudan-header-side {
  width: 140px;
  height: 140px;
  border: 1.5px solid #000;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 6px 5px;
  box-sizing: border-box;
  overflow: hidden;
  gap: 2px;
}

.sudan-header-center {
  grid-column: 1 / -1;
  text-align: center;
  padding: 4px 10px;
}

.sudan-school-name {
  font-family: 'Amiri', serif;
  line-height: 1.2;
}

.sudan-cert-title-badge {
  display: inline-block;
  border: 1.5px solid #000;
  border-radius: 20px;
  padding: 3px 18px;
  margin-top: 4px;
}

.sudan-student-info-box {
  border: 1.5px solid #000;
  border-radius: 8px;
  padding: 8px 12px;
  margin-bottom: 8px;
}

.sudan-table-container {
  margin-bottom: 6px;
  flex: 1;
}

.sudan-subjects-table {
  width: 100%;
  border-collapse: collapse;
  border: 2px solid #000;
  text-align: center;
}

.sudan-subjects-table th,
.sudan-subjects-table td {
  border: 1.5px solid #000;
  padding: 4px 2px;
  font-size: 11px;
}

.sudan-subjects-table th {
  font-weight: 800;
}

.sudan-mini-table {
  width: 100%;
  border-collapse: collapse;
  border: 1px solid #000;
}

.sudan-mini-table th,
.sudan-mini-table td {
  border: 1px solid #000;
  padding: 2.5px;
  font-size: 9.5px;
}

.stamp-circle-sudan {
  width: 76px;
  height: 76px;
  border: 2px solid #1e3a8a;
  border-radius: 50%;
  color: #1e3a8a;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  transform: rotate(-10deg);
  text-align: center;
  padding: 2px;
}

/* ── LANDSCAPE CERTIFICATE STYLES ── */
.pro-cert-page-landscape {
  width: 297mm;
  height: 210mm;
  min-height: 210mm;
  margin: 0 auto;
  padding: 6mm;
  box-sizing: border-box;
  page-break-after: always;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.pro-marksheet-border {
  border: 2.5px solid #000000;
  border-radius: 14px;
  padding: 10px 14px;
  height: 100%;
  box-sizing: border-box;
}

.marksheet-inner-flex {
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.pro-header-grid {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}

.header-box-side {
  border: 1.5px solid #000;
  border-radius: 8px;
  padding: 6px 5px;
  width: 140px;
  height: 140px;
  min-width: 140px;
  min-height: 140px;
  box-sizing: border-box;
  background: #fff;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  gap: 1px;
  text-align: center;
}

.header-box-center {
  flex: 1;
  text-align: center;
  padding: 0 10px;
}

.bismillah-calligraphy {
  font-family: 'Amiri', serif;
  font-size: 15px;
  font-weight: 700;
}

.pro-school-title {
  font-family: 'Amiri', serif;
  font-size: 22px;
  font-weight: 900;
  line-height: 1.2;
}

.pro-logo-img {
  max-height: 60px;
  max-width: 140px;
  object-fit: contain;
}

.pro-logo-badge {
  width: 100%;
  height: 100%;
  border: 1.5px solid #000;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 10px;
  font-weight: 800;
}

.pro-meta-bar {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  border-bottom: 1.5px solid #000;
  padding-bottom: 4px;
  margin-bottom: 6px;
}

.meta-left p, .meta-right p {
  font-size: 12.5px;
}

.meta-right {
  transform: translateX(78px);
}

.pro-table-wrapper {
  margin-bottom: 6px;
}

.pro-horizontal-table {
  width: 100%;
  border-collapse: collapse;
  border: 2px solid #000;
  text-align: center;
}

.pro-horizontal-table th,
.pro-horizontal-table td {
  border: 1.5px solid #000;
  padding: 5px 3px;
  font-size: 11.5px;
}

.pro-horizontal-table th {
  font-weight: 900;
  font-size: 12px;
}

.th-label-side, .td-label-side {
  font-weight: 900;
  width: 115px;
}

.th-total-col, .td-total-col {
  width: 85px;
}

.tr-scores-row td {
  font-size: 13px;
}

.pro-bottom-grid {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 2px;
}

.details-col {
  width: 55%;
  position: relative;
}

.detail-line {
  font-size: 11.5px;
  display: flex;
  align-items: center;
  margin-bottom: 3px;
}

.detail-line .lbl {
  width: 145px;
}

.detail-line .val {
  flex: 1;
}

.stamp-overlay-pos {
  position: absolute;
  left: 20px;
  bottom: 0;
}

.stamp-circle {
  width: 72px;
  height: 72px;
  border: 2px solid #1e3a8a;
  border-radius: 50%;
  color: #1e3a8a;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  transform: rotate(-12deg);
  opacity: 0.85;
}

.left-col {
  width: 42%;
}

.absence-mini-table {
  width: 100%;
  border-collapse: collapse;
  border: 1.5px solid #000;
  text-align: center;
}

.absence-mini-table th,
.absence-mini-table td {
  border: 1px solid #000;
  padding: 3px;
  font-size: 10px;
}

.absence-mini-table th {
  font-weight: 700;
}

.advisor-remarks-box {
  border: 1.5px solid #000;
  border-radius: 8px;
  padding: 6px 8px;
  min-height: 68px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.pro-cover-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10mm;
  height: 100%;
  box-sizing: border-box;
}

.pro-rounded-panel {
  border: 2.5px solid #000000;
  border-radius: 26px;
  padding: 12px 16px;
  height: 100%;
  box-sizing: border-box;
}

.pro-bullet-list {
  list-style: none;
  padding: 0;
  margin: 0 auto;
  text-align: center;
}

.pro-bullet-list li {
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.7;
  text-align: center;
  position: relative;
  padding: 0;
}

.pro-bullet-list li::before {
  content: "• ";
  position: static;
  display: inline;
  font-size: 13px;
  font-weight: 900;
  margin-left: 4px;
}

.panel-inner {
  width: 100%;
  align-items: center;
  text-align: center;
}

.pro-ribbon-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 6px 0;
}

.ribbon-text {
  border: 1.5px solid #000;
  padding: 2px 20px;
  font-size: 13px;
  font-weight: 900;
}

.ribbon-tail-r, .ribbon-tail-l {
  width: 0;
  height: 0;
  border-top: 10px solid transparent;
  border-bottom: 10px solid transparent;
}
.ribbon-tail-r { border-right: 10px solid #000; }
.ribbon-tail-l { border-left: 10px solid #000; }

.pro-scroll-banner {
  border: 1.5px solid #000;
  border-radius: 6px;
  padding: 4px 12px;
  text-align: center;
  font-size: 13px;
  font-weight: 900;
  margin: 4px 0;
}

.main-title-scroll {
  font-size: 15px;
  padding: 5px 18px;
  margin: 10px auto;
  width: 75%;
}

.pro-hexagon-badge {
  border: 1.5px solid #000;
  padding: 2px 18px;
  font-size: 12px;
  font-weight: 900;
  clip-path: polygon(10% 0%, 90% 0%, 100% 50%, 90% 100%, 10% 100%, 0% 50%);
}

.sudan-footer-notice,
.pro-footer-warning {
  text-align: center !important;
  width: 100% !important;
  margin: 0 auto !important;
  transform: none !important;
  padding-left: 0 !important;
  padding-right: 0 !important;
  left: auto !important;
  right: auto !important;
  display: block;
}

@media print {
  body { background: #fff; }
  .sudan-cert-portrait,
  .pro-cert-page-landscape {
    page-break-after: always;
    margin: 0;
    padding: 5mm;
  }
  .sudan-header-side,
  .header-box-side {
    width: 140px !important;
    height: 140px !important;
    min-width: 140px !important;
    min-height: 140px !important;
    flex-shrink: 0 !important;
  }
}
`;export{Lt as default};

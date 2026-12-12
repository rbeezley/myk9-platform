/**
 * The cursor, click ripple and caption bar the walkthrough clips draw over the page
 * (MYK9-2935). Injected as an init script, so it survives every navigation; the caption and
 * cursor position ride sessionStorage across them.
 */
export const OVERLAY = `
(() => {
  const ready = () => {
    if (document.getElementById('__cur')) return;
    const st = document.createElement('style');
    st.textContent = '#__cur{position:fixed;z-index:2147483647;left:0;top:0;width:28px;height:28px;pointer-events:none;transition:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}' +
      '#__rip{position:fixed;z-index:2147483646;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:3px solid #a8432b;pointer-events:none;opacity:0}' +
      '#__rip.go{animation:__r .5s ease-out}@keyframes __r{0%{opacity:.9;transform:scale(.6)}100%{opacity:0;transform:scale(3.2)}}' +
      '#__cap{position:fixed;z-index:2147483645;left:50%;bottom:26px;transform:translateX(-50%);max-width:960px;padding:14px 26px;border-radius:14px;background:rgba(32,26,22,.92);color:#fff;font:600 22px/1.3 system-ui,sans-serif;text-align:center;pointer-events:none;box-shadow:0 6px 24px rgba(0,0,0,.35)}' +
      '#__cap small{display:block;font-weight:500;font-size:15px;opacity:.75;margin-bottom:3px;letter-spacing:.06em;text-transform:uppercase}';
    document.documentElement.appendChild(st);
    const c = document.createElement('div'); c.id='__cur';
    c.innerHTML='<svg viewBox="0 0 24 24" width="28" height="28"><path d="M3 2l7.5 19 2.6-7.9L21 10.5z" fill="#fff" stroke="#201a16" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const r = document.createElement('div'); r.id='__rip';
    const cap = document.createElement('div'); cap.id='__cap'; cap.style.display='none';
    document.documentElement.append(c, r, cap);
    const pos = JSON.parse(sessionStorage.getItem('__pos')||'[40,40]');
    c.style.transform='translate('+pos[0]+'px,'+pos[1]+'px)';
    const capData = sessionStorage.getItem('__capd'); if (capData) window.__setCap(JSON.parse(capData));
  };
  window.__setCap = (d) => {
    const cap = document.getElementById('__cap'); if(!cap) return;
    if (!d) { cap.style.display='none'; return; }
    cap.innerHTML = (d.step?'<small>'+d.step+'</small>':'') + d.text; cap.style.display='block';
  };
  document.addEventListener('mousemove', e => {
    const c = document.getElementById('__cur'); if(!c) return;
    c.style.transform='translate('+e.clientX+'px,'+e.clientY+'px)';
    sessionStorage.setItem('__pos', JSON.stringify([e.clientX,e.clientY]));
  }, true);
  document.addEventListener('mousedown', e => {
    const r = document.getElementById('__rip'); if(!r) return;
    r.style.left=e.clientX+'px'; r.style.top=e.clientY+'px'; r.classList.remove('go'); void r.offsetWidth; r.classList.add('go');
  }, true);
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  new MutationObserver(()=>ready()).observe(document.documentElement,{childList:true});
})();
`;

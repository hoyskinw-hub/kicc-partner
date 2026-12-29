// 휴대폰에서 링크로 열면 '앱으로 설치' 화면을 먼저 보여준다 (홈 화면 설치 유도)
//  · 설치를 웹에서 강제할 수는 없다: 안드로이드 Chrome은 버튼 한 번, 아이폰은 사용자가 직접 추가해야 한다.
//  · 하루 한 번. 설치한 앱(standalone)·컴퓨터·초대/재설정 메일 링크에서는 안 뜬다.
//  · [이미 설치했어요]를 누른 브라우저에서는 다시 안 뜬다. [내 정보]의 설치 방법으로는 언제든 볼 수 있다.
//  · 신규 대리점 가입 링크(?sales=)는 설치하면 담당자 정보가 끊기므로 가입을 마친 뒤에 띄운다.
const UA = navigator.userAgent;
const IOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ANDROID = /android/i.test(UA);
const KAKAO = /kakaotalk/i.test(UA);
const INAPP = KAKAO || /naver\(inapp|instagram|fban|fbav|fb_iab|line\/|daumapps|band\/|everytimeapp|; wv\)/i.test(UA);
const SAMSUNG = /samsungbrowser/i.test(UA);
const INSTALLED = 'portal_app_installed', LATER = 'portal_app_later', HAVE = 'portal_app_have';   // HAVE: 사용자가 이미 설치했다고 알려 준 브라우저
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const today = () => new Date().toLocaleDateString('sv');
const hasToken = () => /access_token=|token_hash=|type=(recovery|invite|signup)|[?&](code|invite)=/.test(location.search + location.hash);
const TOKEN_LINK = hasToken(), RECOVERY = /type=recovery/.test(location.search + location.hash);
const SALES_LINK = /[?&]sales=/.test(location.search);

let ask = null, redraw = () => {};   // 안드로이드 Chrome이 주는 설치 창
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 저장 못 해도 진행 */ } } };
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; ls.set(INSTALLED, null); redraw(); });   // 이 신호가 오면 아직(또는 다시) 설치 안 된 상태
window.addEventListener('appinstalled', () => { ask = null; ls.set(INSTALLED, '1'); redraw(); });

export const canInstall = () => (IOS || ANDROID) && !standalone();
const outside = (android) => (KAKAO && !android ? `kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`
  : `intent://${location.href.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end`);

const share = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg>';
function steps() {
  if (INAPP) return IOS
    ? ['화면 구석의 <b>공유</b> 또는 <b>⋯</b> 버튼을 누릅니다', '<b>Safari로 열기</b> 또는 <b>다른 브라우저로 열기</b>를 누릅니다', '새로 열린 화면에서 설치 안내를 따라 하세요']
    : ['화면 구석의 <b>⋮</b> 버튼을 누릅니다', '<b>다른 브라우저로 열기</b>를 누릅니다', '새로 열린 화면에서 <b>[앱 설치하기]</b>를 누르세요'];
  if (IOS) return [`화면의 <b>공유</b> 버튼 <span class="ins-ic">${share}</span>을 누릅니다. 안 보이면 <b>⋯</b>를 먼저 누르세요`, '목록을 내려 <b>홈 화면에 추가</b>를 누릅니다', '오른쪽 위 <b>추가</b>를 누릅니다', "홈 화면에 생긴 <b>파트너센터</b> 아이콘으로 열고 로그인합니다"];
  if (SAMSUNG) return ['화면 아래 <b>≡</b> 버튼을 누릅니다', '<b>현재 페이지 추가</b>를 누르고 <b>홈 화면</b>을 고릅니다', '홈 화면에 생긴 <b>파트너센터</b> 아이콘으로 엽니다'];
  return ['오른쪽 위 <b>⋮</b> 버튼을 누릅니다', '<b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 누릅니다', '홈 화면에 생긴 <b>파트너센터</b> 아이콘으로 엽니다'];
}

// 설치 화면. root를 주면 화면 전체(첫 화면), 없으면 창으로 띄운다. 사용자가 계속하기를 고르면 끝난다
function show(root) {
  return new Promise((resolve) => {
    const box = document.createElement('div'); let manual = false, busy = false;
    const finish = () => { redraw = () => {}; box.remove(); resolve(); };
    const draw = () => {
      const done = ls.get(INSTALLED) === '1' && !ask, one = !!ask && !INAPP;
      const guide = INAPP || IOS || manual || !one;
      box.className = root ? 'auth-wrap ins' : 'modal-bg ins';
      box.innerHTML = `<div class="${root ? 'auth-card' : 'modal card'} ins-card" role="dialog" aria-modal="true" aria-labelledby="insT">
        <img class="ins-logo" src="icon-192-v2.png" alt="" width="64" height="64">
        ${done ? `<h1 id="insT">파트너센터 앱이 설치되어 있습니다</h1><p class="ins-p">홈 화면이나 앱 목록의 <b>파트너센터</b> 아이콘으로 열어 주세요. 다음부터는 링크를 찾지 않아도 됩니다.</p>`
          : `<h1 id="insT">${INAPP ? '설치하려면 브라우저로 열어 주세요' : '파트너센터를 앱으로 설치하세요'}</h1>
          <p class="ins-p">${INAPP ? `지금은 ${KAKAO ? '카카오톡' : '다른 앱'} 안에서 열려 있어 설치할 수 없습니다.` : '홈 화면 아이콘으로 바로 열 수 있습니다. 링크를 다시 찾지 않아도 됩니다.'}</p>
          ${INAPP && (KAKAO || ANDROID) ? '<button type="button" class="btn primary block" data-out>브라우저로 열기</button>' : ''}
          ${one ? `<button type="button" class="btn primary block" data-ask ${busy ? 'disabled' : ''}>앱 설치하기</button>` : ''}
          ${guide ? `<div class="ins-how">${INAPP && (KAKAO || ANDROID) ? '<b>안 열리면 이렇게 하세요</b>' : one ? '<b>설치가 안 되면 이렇게 하세요</b>' : '<b>설치 방법</b>'}<ol>${steps().map((s) => `<li><span>${s}</span></li>`).join('')}</ol></div>` : ''}
          ${!INAPP && !one ? '<p class="ins-s">이미 설치했다면 홈 화면의 파트너센터 아이콘으로 열어 주세요.</p>' : ''}`}
        <button type="button" class="link ins-skip" data-skip>${done ? '여기서 계속 보기' : INAPP ? '설치하지 않고 여기서 보기' : '오늘은 설치하지 않고 보기'}</button>
        ${root && !done ? '<button type="button" class="link ins-skip" data-have>이미 설치했어요</button>' : ''}</div>`;
      const on = (s, f) => { const b = box.querySelector(s); if (b) b.onclick = f; };
      on('[data-skip]', () => { ls.set(LATER, today()); if (root && done) ls.set(HAVE, '1'); finish(); });   // 설치된 것을 이미 알면 한 번만 알려 준다
      on('[data-have]', () => { ls.set(HAVE, '1'); finish(); });
      on('[data-out]', () => { location.href = outside(ANDROID && !KAKAO); });
      on('[data-ask]', async () => {
        const e = ask; if (!e || busy) return; busy = true; draw();
        try { await e.prompt(); const r = await e.userChoice; if (r?.outcome === 'accepted') ls.set(INSTALLED, '1'); else manual = true; } catch { manual = true; }
        ask = null; busy = false; draw();
      });
    };
    redraw = draw; draw();
    if (root) root.replaceChildren(box); else document.body.appendChild(box);
    if (!root) box.querySelector('.primary, [data-skip]').focus({ preventScroll: true });
  });
}

let shown = false, open = null;
// 화면을 그리기 직전에 부른다. auth: 로그인 전 화면인지. 시작 처리가 겹쳐 불리면 같은 화면이 끝나기를 함께 기다린다
export function installGate(root, auth) { return open || (open = gate(root, auth).finally(() => { open = null; })); }
async function gate(root, auth) {
  if (shown || !canInstall() || RECOVERY || (auth ? TOKEN_LINK : hasToken()) || (auth && SALES_LINK && !INAPP) || ls.get(HAVE) === '1' || ls.get(LATER) === today()) return;
  shown = true;
  if (KAKAO) { try { if (!sessionStorage.getItem('portal_out')) { sessionStorage.setItem('portal_out', '1'); location.href = outside(false); } } catch { /* 버튼으로 */ } }
  await show(root);
}
export const installHelp = () => show(null);

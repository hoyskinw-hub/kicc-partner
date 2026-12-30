// All selections are scoped to this render. Never persist drafts, images or tokens.
async function photo(file) {
  if (!file) return '';
  if (file.size > 16 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error();
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    // Keep the original detail on small files. For large photos reduce the longest
    // edge on the device, before base64 expansion and server-side JPEG validation.
    for (const [size, quality] of [[1280, .88], [960, .86], [768, .83], [640, .8], [480, .78]]) {
      const scale = Math.min(1, size / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      if (Math.min(canvas.width, canvas.height) < 48) throw Error();
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (data && data.length <= 256 * 1024) return data;
    }
    throw Error();
  } finally { img.close(); }
}

export async function showProducts(main, { sb, esc, liveSearch, user, ready }) {
  const start = performance.now();
  let profileMs, filesMs;
  const [{ data: profile, error }, { openTrial }] = await Promise.all([
    sb.from('profiles').select('id,role,status').eq('id', user).single()
      .then(result => { profileMs = performance.now() - start; return result; }),
    import('./easypos-web.js?v=68f6d9c').then(module => { filesMs = performance.now() - start; return module; }),
  ]);
  if (!main.isConnected) return;
  if (error || profile?.id !== user || profile.role !== 'admin' || profile.status !== 'approved') {
    main.textContent = '총관리자 권한을 확인하지 못했습니다. 다시 접속해 주세요.';
    return;
  }
  ready?.(filesMs, profileMs);
  const production = location.origin === 'https://kiccpartner.ssokpos.com' ||
    (location.origin === 'https://hoyskinw-hub.github.io' && location.pathname.startsWith('/kicc-partner/'));
  if (!production && !document.documentElement.hasAttribute('data-ep-trial')) {
    main.innerHTML = '<a class="btn primary" href="https://kiccpartner.ssokpos.com/?go=easypos">파트너스에서 이지포스 상품등록 열기</a>';
    return;
  }
  if (main.isConnected) return openTrial(main, {sb, user, esc, liveSearch, photo,
    endpoint: production ? 'https://erp.ssokpos.com/partner-easypos' : location.origin + '/trial'});
}

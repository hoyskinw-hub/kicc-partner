// All selections are scoped to this render. Never persist drafts, images or tokens.
async function photo(file) {
  if (!file) return '';
  if (file.size > 16 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error();
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    for (const size of [1280, 960, 640]) {
      const scale = Math.min(1, size / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', .88).split(',')[1];
      if (data && data.length < 1398100) return data;
    }
    throw Error();
  } finally { img.close(); }
}

export async function showProducts(main, { sb, esc, liveSearch, user }) {
  const [{ data: profile, error }, { openTrial }] = await Promise.all([
    sb.from('profiles').select('id,role,status').eq('id', user).single(),
    import('./easypos-web.js?v=0184706'),
  ]);
  if (error || !main.isConnected || profile?.id !== user || profile.role !== 'admin' || profile.status !== 'approved') return;
  const production = location.origin === 'https://kiccpartner.ssokpos.com' ||
    (location.origin === 'https://hoyskinw-hub.github.io' && location.pathname.startsWith('/kicc-partner/'));
  if (!production && !document.documentElement.hasAttribute('data-ep-trial')) {
    main.innerHTML = '<a class="btn primary" href="https://kiccpartner.ssokpos.com/?go=easypos">파트너스에서 이지포스 상품등록 열기</a>';
    return;
  }
  if (main.isConnected) return openTrial(main, {sb, user, esc, liveSearch, photo,
    endpoint: production ? 'https://erp.ssokpos.com/partner-easypos' : location.origin + '/trial'});
}

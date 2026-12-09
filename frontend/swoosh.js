/* Linha decorativa do hero: sai do botão "Explorar catálogo", dá a volta por baixo do círculo e entra por trás dele,
   como o arco da logo. É desenhada aos poucos quando a página abre (desligada no celular e em "reduzir movimento"). */
(function () {
  var NS = 'http://www.w3.org/2000/svg';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var drawn = false, timer;

  function build(animate) {
    var old = document.querySelector('.hero__swoosh'); if (old) old.remove();
    var hero = document.querySelector('.hero'), btn = document.querySelector('.hero__cta a'), orb = document.querySelector('.orb');
    if (!hero || !btn || !orb || window.innerWidth <= 980) return;
    var H = hero.getBoundingClientRect(), B = btn.getBoundingClientRect(), O = orb.getBoundingClientRect();
    if (!O.width || !B.width) return;
    var X = function (v) { return v - H.left; }, Y = function (v) { return v - H.top; };
    var cx = X(O.left + O.width / 2), cy = Y(O.top + O.height / 2), R = O.width / 2;
    var S = [X(B.right) - 34, Y(B.bottom) + 2];
    var rad = Math.PI / 180, RO = R + 36;
    var on = function (d, r) { return [cx + Math.cos(d * rad) * r, cy + Math.sin(d * rad) * r]; };
    var bez = function (P0, P1, P2, P3, N) {
      var o = []; for (var i = 0; i <= N; i++) { var t = i / N, u = 1 - t;
        o.push([0, 1].map(function (j) { return u * u * u * P0[j] + 3 * u * u * t * P1[j] + 3 * u * t * t * P2[j] + t * t * t * P3[j]; })); }
      return o;
    };
    var Bt = [cx - 10, cy + RO];                                  // ponto mais baixo da volta
    var ang = 14, Rt = on(ang, RO), kq = 4 / 3 * Math.tan((90 - ang) * rad / 4) * RO;
    var tr = [Math.sin(ang * rad), -Math.cos(ang * rad)];
    var Hid = on(-4, R - 80);                                     // some por trás do círculo (altura do "Fitoterápicos")
    var seg1 = bez(S, [S[0] + 150, S[1] + 88], [Bt[0] - 330, Bt[1] + 2], Bt, 60);
    var seg2 = bez(Bt, [Bt[0] + kq, Bt[1]], [Rt[0] - tr[0] * kq, Rt[1] - tr[1] * kq], Rt, 50);
    var seg3 = bez(Rt, [Rt[0] + tr[0] * 42, Rt[1] + tr[1] * 42], [Hid[0] + 70, Hid[1] + 60], Hid, 30);
    var samp = seg1.concat(seg2.slice(1), seg3.slice(1)), M = samp.length, top = [], bot = [];
    for (var i = 0; i < M; i++) {                                 // faixa afunilada (fina nas pontas, ~13px no meio)
      var t = i / (M - 1), a = samp[Math.max(0, i - 1)], b = samp[Math.min(M - 1, i + 1)];
      var tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      var w = 2 + 11 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.12)), .8);
      top.push([samp[i][0] - ty * w * .2, samp[i][1] + tx * w * .2]); bot.push([samp[i][0] + ty * w * .8, samp[i][1] - tx * w * .8]);
    }
    var f = function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); };
    var d = 'M' + top.map(f).join('L') + 'L' + bot.reverse().map(f).join('L') + 'Z';
    var mid = 'M' + samp.map(f).join('L');
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'hero__swoosh' + (animate ? ' is-drawing' : ''));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', H.width); svg.setAttribute('height', H.height); svg.setAttribute('viewBox', '0 0 ' + H.width + ' ' + H.height);
    svg.innerHTML = '<defs><linearGradient id="swg" gradientUnits="userSpaceOnUse" x1="' + S[0] + '" y1="0" x2="' + (cx + R) + '" y2="0"><stop offset="0" stop-color="#f5b72b"/><stop offset=".3" stop-color="#4fc3cd"/><stop offset="1" stop-color="#8be6ec"/></linearGradient>' +
      '<filter id="swb" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="5"/></filter>' +
      '<mask id="swm" maskUnits="userSpaceOnUse" x="0" y="0" width="' + H.width + '" height="' + H.height + '"><path class="swm" d="' + mid + '" fill="none" stroke="#fff" stroke-width="70" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></mask></defs>' +
      '<g mask="url(#swm)"><path d="' + d + '" fill="url(#swg)" opacity=".5" filter="url(#swb)"/><path d="' + d + '" fill="url(#swg)"/></g>';
    hero.appendChild(svg);
  }

  function run() { build(!drawn && !reduce); drawn = true; }
  function start() { (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(function () { requestAnimationFrame(run); }); }
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
  window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(function () { if (drawn) build(false); }, 150); });
})();

// Hybrid Monograph Print Plates — client-side Classic Mac Atkinson 1-bit dithering & original/print toggle
(function () {
  if (window.__monographPlateWired) return;
  window.__monographPlateWired = true;

  function isDark() {
    var t = document.documentElement.getAttribute('data-theme') || 'legacy';
    return t === 'dark' || t === 'legacy';
  }

  function renderBayerPlate(fig) {
    var img = fig.querySelector('.plate-frame img');
    var canvas = fig.querySelector('.plate-bayer');
    if (!img || !canvas) return;

    if (!img.complete || !img.naturalWidth || !img.naturalHeight) {
      if (img.dataset.bayerWaiting !== '1') {
        img.dataset.bayerWaiting = '1';
        img.addEventListener('load', function () {
          img.dataset.bayerWaiting = '';
          renderBayerPlate(fig);
        }, { once: true });
      }
      return;
    }

    var nw = img.naturalWidth;
    var nh = img.naturalHeight;
    var isCropped = fig.classList.contains('is-cropped');
    var cw = img.clientWidth || 640;
    var ch = img.clientHeight || Math.round(cw * (nh / nw));
    var aspect = isCropped && ch > 0 ? cw / ch : nw / nh;

    var tw = Math.min(560, Math.max(360, Math.round(cw * 0.85)));
    var th = Math.max(120, Math.round(tw / aspect));

    var sx = 0, sy = 0, sw = nw, sh = nh;
    if (isCropped) {
      var natAspect = nw / nh;
      if (natAspect > aspect) {
        sw = Math.round(nh * aspect);
        sx = Math.round((nw - sw) * 0.5);
      } else if (natAspect < aspect) {
        sh = Math.round(nw / aspect);
        sy = Math.round((nh - sh) * 0.4);
      }
    }

    var off = document.createElement('canvas');
    off.width = tw;
    off.height = th;
    var octx = off.getContext('2d', { willReadFrequently: true });
    if (!octx) return;

    try {
      octx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);
      var src = octx.getImageData(0, 0, tw, th);
      var data = src.data;
      var total = tw * th;
      var lum = new Float32Array(total);
      var hist = new Uint32Array(256);

      for (var i = 0; i < total; i++) {
        var o = i * 4;
        var v = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
        lum[i] = v;
        var bin = Math.max(0, Math.min(255, Math.round(v)));
        hist[bin]++;
      }

      var loCut = Math.floor(total * 0.04);
      var hiCut = Math.floor(total * 0.96);
      var acc = 0, p4 = 0, p96 = 255;
      for (var b = 0; b < 256; b++) {
        acc += hist[b];
        if (acc >= loCut) { p4 = b; break; }
      }
      acc = 0;
      for (var b2 = 0; b2 < 256; b2++) {
        acc += hist[b2];
        if (acc >= hiCut) { p96 = b2; break; }
      }

      var stretch = p96 > p4 + 12;
      var span = stretch ? (p96 - p4) : 255;
      var theme = document.documentElement.getAttribute('data-theme') || 'legacy';
      var ink = theme === 'legacy' ? [12, 11, 10] : theme === 'dark' ? [25, 44, 92] : [20, 43, 111];
      var paper = theme === 'legacy' ? [221, 211, 194] : theme === 'dark' ? [235, 231, 218] : [221, 212, 198];

      canvas.width = tw;
      canvas.height = th;
      var ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      var out = ctx.createImageData(tw, th);
      var od = out.data;

      // Bill Atkinson 1-bit error diffusion (diffuses 6/8 of error across 6 neighbors)
      var work = new Float32Array(total);
      for (var k = 0; k < total; k++) {
        var n = stretch ? (lum[k] - p4) / span : lum[k] / 255;
        if (n < 0) n = 0;
        else if (n > 1) n = 1;
        work[k] = n;
      }

      for (var y = 0; y < th; y++) {
        var rowOff = y * tw;
        for (var x = 0; x < tw; x++) {
          var idx = rowOff + x;
          var oldVal = work[idx];
          var newVal = oldVal < 0.5 ? 0 : 1;
          var err = (oldVal - newVal) * 0.125;
          var col = newVal === 0 ? ink : paper;
          var p = idx * 4;
          od[p] = col[0];
          od[p + 1] = col[1];
          od[p + 2] = col[2];
          od[p + 3] = 255;

          if (x + 1 < tw) work[idx + 1] += err;
          if (x + 2 < tw) work[idx + 2] += err;
          if (y + 1 < th) {
            var nextRow = idx + tw;
            if (x - 1 >= 0) work[nextRow - 1] += err;
            work[nextRow] += err;
            if (x + 1 < tw) work[nextRow + 1] += err;
          }
          if (y + 2 < th) work[idx + tw * 2] += err;
        }
      }

      ctx.putImageData(out, 0, 0);
      fig.classList.add('is-dithered');
    } catch (_) {
      // If canvas is ever blocked/tainted, gracefully keep the underlying image visible.
      fig.classList.remove('is-dithered');
    }
  }

  function wirePlates() {
    var plates = document.querySelectorAll('.mono-plate');
    plates.forEach(function (fig) {
      if (fig.dataset.plateWired !== '1') {
        fig.dataset.plateWired = '1';
        var btn = fig.querySelector('.plate-toggle');
        if (btn) {
          btn.addEventListener('click', function () {
            var orig = fig.classList.toggle('is-original');
            btn.setAttribute('aria-pressed', orig ? 'true' : 'false');
            btn.textContent = orig ? 'print' : 'original';
          });
        }
      }
      if (fig.getAttribute('data-plate-mode') === 'bayer') {
        renderBayerPlate(fig);
      }
    });
  }

  function rerenderAllBayer() {
    document.querySelectorAll('.mono-plate[data-plate-mode="bayer"]').forEach(renderBayerPlate);
  }

  var observer = new MutationObserver(function (mutations) {
    for (var i = 0; i < mutations.length; i++) {
      if (mutations[i].attributeName === 'data-theme') {
        rerenderAllBayer();
        break;
      }
    }
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wirePlates, { once: true });
  } else {
    wirePlates();
  }
  document.addEventListener('astro:page-load', wirePlates);
})();

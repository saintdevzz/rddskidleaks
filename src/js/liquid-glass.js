(function() {
    var filter = document.getElementById("liquid-glass-refraction");
    var mapImg = filter ? filter.querySelector("feImage") : null;
    var nav = document.querySelector(".topbar");
    if (!filter || !mapImg || !nav) {
        return;
    }

    var radius = 14;
    var bevel = 22;
    var lastW = 0;
    var lastH = 0;
    var raf = 0;

    function sdf(x, y, w, h) {
        var qx = Math.abs(x - w / 2) - (w / 2 - radius);
        var qy = Math.abs(y - h / 2) - (h / 2 - radius);
        var ax = Math.max(qx, 0);
        var ay = Math.max(qy, 0);
        return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - radius;
    }

    function generate(w, h) {
        var canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext("2d");
        if (!ctx) {
            return null;
        }

        var img = ctx.createImageData(w, h);
        var data = img.data;

        for (var y = 0; y < h; y++) {
            for (var x = 0; x < w; x++) {
                var inside = -sdf(x, y, w, h);
                var t = Math.max(0, Math.min(1, inside / bevel));
                var mag = inside >= bevel ? 0 : Math.pow(1 - t, 1.4);

                var gx = sdf(x + 1, y, w, h) - sdf(x - 1, y, w, h);
                var gy = sdf(x, y + 1, w, h) - sdf(x, y - 1, w, h);
                var gl = Math.hypot(gx, gy) || 1;
                var ox = (-gx / gl) * mag;
                var oy = (-gy / gl) * mag;

                var o = (y * w + x) * 4;
                data[o] = 128 + ox * 127;
                data[o + 1] = 128 + oy * 127;
                data[o + 2] = 128;
                data[o + 3] = 255;
            }
        }

        ctx.putImageData(img, 0, 0);
        return canvas.toDataURL("image/png");
    }

    function update() {
        var rect = nav.getBoundingClientRect();
        var w = Math.max(2, Math.round(rect.width));
        var h = Math.max(2, Math.round(rect.height));
        if (w === lastW && h === lastH) {
            return;
        }
        lastW = w;
        lastH = h;

        try {
            var url = generate(w, h);
            if (url) {
                mapImg.setAttribute("width", String(w));
                mapImg.setAttribute("height", String(h));
                mapImg.setAttribute("href", url);
            }
        } catch (err) {}
    }

    function schedule() {
        if (raf) {
            return;
        }
        raf = requestAnimationFrame(function() {
            raf = 0;
            update();
        });
    }

    update();

    if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(schedule).observe(nav);
    }
    window.addEventListener("resize", schedule);
})();

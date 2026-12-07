// Live status for the landing page (external file so it works under the production CSP).
(function () {
  var $ = function (id) { return document.getElementById(id); };
  $('year').textContent = new Date().getFullYear();

  // Hide the docs button when Swagger is disabled (production default).
  fetch('/api/docs', { method: 'HEAD' })
    .then(function (r) { if (!r.ok) { $('docs').hidden = true; } })
    .catch(function () { $('docs').hidden = true; });

  function setValue(el, state, text) {
    el.dataset.state = state;
    el.lastChild.textContent = text;
  }

  function check() {
    var started = performance.now();
    fetch('/api/health', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (body) {
        var ms = Math.round(performance.now() - started);
        var c = (body && body.checks) || {};
        var ok = body && body.status === 'ok';
        setValue($('api'), 'up', 'Online');
        setValue($('db'), c.database === 'up' ? 'up' : 'down', c.database === 'up' ? 'Connected' : 'Unavailable');
        setValue($('redis'), c.redis === 'up' ? 'up' : 'down', c.redis === 'up' ? 'Connected' : 'Unavailable');
        setValue($('latency'), 'up', ms + ' ms');
        $('pill').dataset.state = ok ? 'ok' : 'degraded';
        $('pill-text').textContent = ok ? 'Server is running' : 'Server is running · degraded';
        $('checked').textContent = 'Last checked ' + new Date().toLocaleTimeString();
      })
      .catch(function () {
        setValue($('api'), 'down', 'Unreachable');
        setValue($('db'), 'down', 'Unknown');
        setValue($('redis'), 'down', 'Unknown');
        setValue($('latency'), 'down', '—');
        $('pill').dataset.state = 'down';
        $('pill-text').textContent = 'Server unreachable';
      });
  }

  check();
  setInterval(check, 15000);
})();

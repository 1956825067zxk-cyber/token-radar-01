(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) {
    return;
  }

  var app = document.getElementById('board') || document.body;

  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    minTvl: 0,
    watchlistOnly: false,
    tab: 'pre-token',
    sort: 'implied',
    dir: -1,
    selected: null
  };

  function clamp(value, minVal, maxVal) {
    return Math.min(maxVal, Math.max(minVal, value));
  }

  function fmtUsd(n) {
    if (n === null || n === undefined || isNaN(n)) {
      return 'n/a';
    }
    var abs = Math.abs(n);
    var sign = n < 0 ? '-' : '';
    if (abs >= 1e9) {
      return sign + '$' + (abs / 1e9).toFixed(2) + 'B';
    }
    if (abs >= 1e6) {
      return sign + '$' + (abs / 1e6).toFixed(1) + 'M';
    }
    if (abs >= 1e3) {
      return sign + '$' + Math.round(abs / 1e3) + 'K';
    }
    return sign + '$' + Math.round(abs);
  }

  function fmtPct(n) {
    if (n === null || n === undefined || isNaN(n)) {
      return 'n/a';
    }
    return (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined || isNaN(days)) {
      return 'unknown';
    }
    if (days >= 365) {
      return (days / 365).toFixed(1) + 'y';
    }
    return Math.round(days) + 'd';
  }

  function appendChildren(node, child) {
    if (child === null || child === undefined || child === false) {
      return;
    }
    if (Array.isArray(child)) {
      for (var i = 0; i < child.length; i++) {
        appendChildren(node, child[i]);
      }
      return;
    }
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
      return;
    }
    node.appendChild(child);
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var val = attrs[key];
        if (val === null || val === undefined || val === false) {
          continue;
        }
        if (key === 'class' || key === 'className') {
          node.className = val;
        } else if (key === 'text') {
          node.textContent = String(val);
        } else if (key === 'html') {
          node.innerHTML = String(val);
        } else if (key.indexOf('on') === 0 && typeof val === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), val);
        } else if (key === 'checked' || key === 'selected' || key === 'disabled') {
          node[key] = Boolean(val);
        } else if (key === 'value') {
          node.value = String(val);
        } else {
          node.setAttribute(key, val === true ? '' : String(val));
        }
      }
    }
    for (var j = 2; j < arguments.length; j++) {
      appendChildren(node, arguments[j]);
    }
    return node;
  }

  function impliedOf(row, model) {
    var rawGrowth = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var growth = clamp(rawGrowth, model.growth_floor, model.growth_cap);
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var boundedAge = Math.min(Math.max(age, 0), model.maturity_days);
    var maturity = model.maturity_floor + (boundedAge / model.maturity_days) * model.maturity_range;
    var chainCount = row.chains ? row.chains.length : 0;
    var breadth = 1 + 0.01 * Math.min(Math.max(chainCount - 1, 0), 10);
    var raw = row.tvl_usd * model.base_multiple * row.cat_multiple * growthMult * maturity * breadth;
    return Math.max(1, Math.round(raw));
  }

  function uniqueCategories() {
    var seen = Object.create(null);
    var list = [];
    for (var i = 0; i < DATA.rows.length; i++) {
      var cat = DATA.rows[i].category;
      if (cat && !seen[cat]) {
        seen[cat] = true;
        list.push(cat);
      }
    }
    list.sort();
    return list;
  }

  function uniqueChains() {
    var seen = Object.create(null);
    var list = [];
    for (var i = 0; i < DATA.rows.length; i++) {
      var chains = DATA.rows[i].chains || [];
      for (var j = 0; j < chains.length; j++) {
        var c = chains[j];
        if (c && !seen[c]) {
          seen[c] = true;
          list.push(c);
        }
      }
    }
    list.sort();
    return list;
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    var out = [];
    for (var i = 0; i < DATA.rows.length; i++) {
      var r = DATA.rows[i];
      if (state.category !== 'all' && r.category !== state.category) {
        continue;
      }
      if (state.chain !== 'all') {
        if (!r.chains || r.chains.indexOf(state.chain) === -1) {
          continue;
        }
      }
      if (r.tvl_usd < state.minTvl) {
        continue;
      }
      if (state.watchlistOnly && !r.watchlist) {
        continue;
      }
      if (q) {
        var matched = false;
        if (r.name && r.name.toLowerCase().indexOf(q) !== -1) {
          matched = true;
        } else if (r.slug && r.slug.toLowerCase().indexOf(q) !== -1) {
          matched = true;
        } else if (r.category && r.category.toLowerCase().indexOf(q) !== -1) {
          matched = true;
        } else if (r.chains) {
          for (var j = 0; j < r.chains.length; j++) {
            if (r.chains[j].toLowerCase().indexOf(q) !== -1) {
              matched = true;
              break;
            }
          }
        }
        if (!matched) {
          continue;
        }
      }
      out.push(r);
    }
    return out;
  }

  function compareSlug(a, b) {
    if (a.slug < b.slug) {
      return -1;
    }
    if (a.slug > b.slug) {
      return 1;
    }
    return 0;
  }

  function sortedRows(list) {
    var copy = list.slice();
    var key = state.sort;
    var dir = state.dir;
    copy.sort(function (a, b) {
      var cmp = 0;
      if (key === 'name') {
        var an = (a.name || '').toLowerCase();
        var bn = (b.name || '').toLowerCase();
        cmp = an < bn ? -1 : an > bn ? 1 : 0;
        if (cmp !== 0) {
          return cmp * dir;
        }
        return compareSlug(a, b);
      }
      if (key === 'tvl') {
        cmp = a.tvl_usd - b.tvl_usd;
        if (cmp !== 0) {
          return cmp * dir;
        }
        return compareSlug(a, b);
      }
      if (key === 'growth') {
        var ag = a.change_7d === null || a.change_7d === undefined ? -Infinity : a.change_7d;
        var bg = b.change_7d === null || b.change_7d === undefined ? -Infinity : b.change_7d;
        if (ag === -Infinity && bg === -Infinity) {
          return compareSlug(a, b);
        }
        if (ag === -Infinity) {
          return 1;
        }
        if (bg === -Infinity) {
          return -1;
        }
        cmp = ag - bg;
        if (cmp !== 0) {
          return cmp * dir;
        }
        return compareSlug(a, b);
      }
      if (key === 'age') {
        var aa = a.age_days === null || a.age_days === undefined ? Infinity : a.age_days;
        var ba = b.age_days === null || b.age_days === undefined ? Infinity : b.age_days;
        if (aa === Infinity && ba === Infinity) {
          return compareSlug(a, b);
        }
        if (aa === Infinity) {
          return 1;
        }
        if (ba === Infinity) {
          return -1;
        }
        cmp = aa - ba;
        if (cmp !== 0) {
          return cmp * dir;
        }
        return compareSlug(a, b);
      }
      cmp = a.implied_value_usd - b.implied_value_usd;
      if (cmp !== 0) {
        return cmp * dir;
      }
      return compareSlug(a, b);
    });
    return copy;
  }

  function readHash() {
    var raw = window.location.hash || '';
    if (raw.charAt(0) === '#') {
      raw = raw.slice(1);
    }
    var params = new URLSearchParams(raw);
    state.q = params.get('q') || '';
    state.category = params.get('category') || 'all';
    state.chain = params.get('chain') || 'all';
    var tvl = Number(params.get('minTvl') || '0');
    state.minTvl = !isNaN(tvl) && tvl > 0 ? tvl : 0;
    state.watchlistOnly = params.get('watchlist') === '1';
    var tab = params.get('tab');
    state.tab = tab === 'live' ? 'live' : 'pre-token';
    var selected = params.get('p');
    state.selected = selected || null;
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) {
      params.set('q', state.q);
    }
    if (state.category !== 'all') {
      params.set('category', state.category);
    }
    if (state.chain !== 'all') {
      params.set('chain', state.chain);
    }
    if (state.minTvl > 0) {
      params.set('minTvl', String(state.minTvl));
    }
    if (state.watchlistOnly) {
      params.set('watchlist', '1');
    }
    if (state.tab !== 'pre-token') {
      params.set('tab', state.tab);
    }
    if (state.selected) {
      params.set('p', state.selected);
    }
    var serialized = params.toString();
    var target = serialized ? '#' + serialized : window.location.pathname + window.location.search;
    try {
      window.history.replaceState(null, '', target);
    } catch (err) {
      window.location.hash = serialized ? '#' + serialized : '';
    }
  }

  function resetFilters() {
    state.q = '';
    state.category = 'all';
    state.chain = 'all';
    state.minTvl = 0;
    state.watchlistOnly = false;
    writeHash();
    render();
  }

  var dialog = el('dialog', {
    class: 'detail',
    id: 'detail',
    onclose: function () {
      if (state.selected !== null) {
        state.selected = null;
        writeHash();
        syncSelectedRowHighlight();
      }
    },
    onclick: function (e) {
      if (e.target === dialog) {
        closeDetail();
      }
    }
  });

  function syncSelectedRowHighlight() {
    var trs = app.querySelectorAll('tr[data-slug]');
    for (var i = 0; i < trs.length; i++) {
      var tr = trs[i];
      if (state.selected && tr.getAttribute('data-slug') === state.selected) {
        tr.setAttribute('data-selected', 'true');
      } else {
        tr.removeAttribute('data-selected');
      }
    }
  }

  function closeDetail() {
    if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
        state.selected = null;
        writeHash();
        syncSelectedRowHighlight();
      }
    } else if (state.selected !== null) {
      state.selected = null;
      writeHash();
      syncSelectedRowHighlight();
    }
  }

  function findRowBySlug(slug) {
    for (var i = 0; i < DATA.rows.length; i++) {
      if (DATA.rows[i].slug === slug) {
        return DATA.rows[i];
      }
    }
    return null;
  }

  function openDetail(slug) {
    var row = findRowBySlug(slug);
    if (!row) {
      state.selected = null;
      writeHash();
      return;
    }
    state.selected = slug;
    writeHash();
    syncSelectedRowHighlight();

    while (dialog.firstChild) {
      dialog.removeChild(dialog.firstChild);
    }

    var chainsLabel = row.chains && row.chains.length ? row.chains.join(', ') : 'multi-chain';
    var recomputed = impliedOf(row, DATA.model);
    var equal = recomputed === row.implied_value_usd;

    var head = el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name' }, 'Rank ' + row.rank + ' of ' + DATA.board_size),
        el('h2', null, row.name),
        el('p', { class: 'sub' }, row.category + ' on ' + chainsLabel)
      ),
      el('button', {
        class: 'close',
        type: 'button',
        'aria-label': 'Close protocol detail',
        onclick: closeDetail
      }, 'Close')
    );

    var equationRows = [
      ['TVL', fmtUsd(row.tvl_usd)],
      ['Seven-day growth', fmtPct(row.change_7d)],
      ['Age with no token', fmtAge(row.age_days)],
      ['Category multiple', row.cat_multiple.toFixed(4) + 'x'],
      ['Growth multiplier', row.growth_multiplier.toFixed(4) + 'x'],
      ['Maturity multiplier', row.maturity_multiplier.toFixed(4) + 'x'],
      ['Breadth multiplier', row.breadth_multiplier.toFixed(4) + 'x'],
      ['Implied value', fmtUsd(row.implied_value_usd)]
    ];

    var equation = el('div', { class: 'equation' });
    for (var i = 0; i < equationRows.length; i++) {
      equation.appendChild(
        el('div', null,
          el('span', null, equationRows[i][0]),
          el('b', { class: 'num' }, equationRows[i][1])
        )
      );
    }

    var modelNote = el('p', { class: 'sub' },
      'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' +
      fmtUsd(recomputed) +
      (equal ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') +
      ' This is an estimate, not a price.'
    );

    var valueSection = el('section', { class: 'detail-section' },
      el('h3', null, 'Implied value'),
      equation,
      modelNote
    );

    var stepsList = el('ol', { class: 'steps' });
    var steps = row.farm_steps || [];
    for (var j = 0; j < steps.length; j++) {
      var step = steps[j];
      var idx = step.indexOf(' Cost: ');
      if (idx !== -1) {
        var action = step.slice(0, idx);
        var tail = step.slice(idx + 1);
        stepsList.appendChild(
          el('li', null,
            el('b', null, action),
            ' ',
            el('span', { class: 'cost' }, tail)
          )
        );
      } else {
        stepsList.appendChild(el('li', null, step));
      }
    }

    var farmSection = el('section', { class: 'detail-section' },
      el('h3', null, 'Farm plan'),
      stepsList
    );

    dialog.appendChild(head);
    dialog.appendChild(valueSection);
    dialog.appendChild(farmSection);

    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'mark', 'aria-hidden': 'true' }),
        el('span', { class: 'brand-name' }, 'Token Radar')
      ),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ' + DATA.as_of),
        el('span', null, 'DefiLlama protocol index'),
        el('span', null, DATA.model_version + ' model')
      )
    );
  }

  function lede() {
    var floorM = DATA.floor_usd / 1e6;
    var factItems = [
      ['Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size],
      ['Pre-token rows scored', String(DATA.board_size)],
      ['Early rows below the floor', String(DATA.early_size)],
      ['Wrapped & staked set aside', String(DATA.excluded_size)],
      ['Live-token protocols set aside', String(DATA.live_size)]
    ];

    var facts = el('div', { class: 'facts' });
    for (var i = 0; i < factItems.length; i++) {
      facts.appendChild(
        el('div', { class: 'fact' },
          el('span', { class: 'sub' }, factItems[i][0]),
          el('b', null, factItems[i][1])
        )
      );
    }

    return el('section', { class: 'lede' },
      el('h1', null, DATA.board_size + ' pre-token protocols, ranked by implied value'),
      el('p', null,
        'The watchlist is the floor: every protocol with at least $' + floorM +
        'M of TVL and no token on record. The early radar adds ' + DATA.early_size +
        ' pre-token protocols below that floor. Implied value is a model, not a promise.'
      ),
      facts
    );
  }

  function spotlight() {
    var top = DATA.rows.slice(0, 3);
    var wrap = el('section', { class: 'spotlight', 'aria-label': 'Top ranked pre-token protocols' });

    for (var i = 0; i < top.length; i++) {
      (function (r, idx) {
        var firstChain = r.chains && r.chains.length ? r.chains[0] : 'multi-chain';
        wrap.appendChild(
          el('article', {
            class: 'pick',
            role: 'button',
            tabindex: '0',
            onclick: function () {
              openDetail(r.slug);
            },
            onkeydown: function (e) {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openDetail(r.slug);
              }
            }
          },
            el('span', { class: 'pick-rank' }, 'RANK ' + (r.rank || idx + 1)),
            el('h3', null, r.name),
            el('div', { class: 'pick-num' }, fmtUsd(r.implied_value_usd)),
            el('div', { class: 'pick-sub' }, r.category + ' on ' + firstChain + ' · TVL ' + fmtUsd(r.tvl_usd))
          )
        );
      })(top[i], i);
    }

    return wrap;
  }

  function controls(filteredCount) {
    var categories = uniqueCategories();
    var chains = uniqueChains();

    var searchInput = el('input', {
      id: 'ctrl-search',
      type: 'search',
      placeholder: 'Search name, category or chain',
      value: state.q,
      oninput: function (e) {
        state.q = e.target.value;
        writeHash();
        render();
      }
    });

    var categorySelect = el('select', {
      id: 'ctrl-category',
      onchange: function (e) {
        state.category = e.target.value;
        writeHash();
        render();
      }
    }, el('option', { value: 'all', selected: state.category === 'all' }, 'All categories'));

    for (var i = 0; i < categories.length; i++) {
      categorySelect.appendChild(
        el('option', { value: categories[i], selected: state.category === categories[i] }, categories[i])
      );
    }

    var chainSelect = el('select', {
      id: 'ctrl-chain',
      onchange: function (e) {
        state.chain = e.target.value;
        writeHash();
        render();
      }
    }, el('option', { value: 'all', selected: state.chain === 'all' }, 'All chains'));

    for (var j = 0; j < chains.length; j++) {
      chainSelect.appendChild(
        el('option', { value: chains[j], selected: state.chain === chains[j] }, chains[j])
      );
    }

    var tvlOptions = [
      [0, 'Any TVL'],
      [50000000, '$50M+'],
      [100000000, '$100M+'],
      [500000000, '$500M+'],
      [1000000000, '$1B+']
    ];
    var tvlSelect = el('select', {
      id: 'ctrl-tvl',
      onchange: function (e) {
        state.minTvl = Number(e.target.value) || 0;
        writeHash();
        render();
      }
    });
    for (var k = 0; k < tvlOptions.length; k++) {
      tvlSelect.appendChild(
        el('option', {
          value: String(tvlOptions[k][0]),
          selected: state.minTvl === tvlOptions[k][0]
        }, tvlOptions[k][1])
      );
    }

    var watchlistCheck = el('label', { class: 'check', for: 'ctrl-watchlist' },
      el('input', {
        id: 'ctrl-watchlist',
        type: 'checkbox',
        checked: state.watchlistOnly,
        onchange: function (e) {
          state.watchlistOnly = Boolean(e.target.checked);
          writeHash();
          render();
        }
      }),
      el('span', null, 'Watchlist only')
    );

    var preBtn = el('button', {
      type: 'button',
      class: state.tab === 'pre-token' ? 'primary' : '',
      'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false',
      onclick: function () {
        if (state.tab !== 'pre-token') {
          state.tab = 'pre-token';
          writeHash();
          render();
        }
      }
    }, 'Pre-token');

    var liveBtn = el('button', {
      type: 'button',
      class: state.tab === 'live' ? 'primary' : '',
      'aria-pressed': state.tab === 'live' ? 'true' : 'false',
      onclick: function () {
        if (state.tab !== 'live') {
          state.tab = 'live';
          writeHash();
          render();
        }
      }
    }, 'Live token');

    var countText = state.tab === 'pre-token'
      ? filteredCount + ' rows shown'
      : DATA.live.length + ' live-token protocols';

    return el('section', { class: 'controls', 'aria-label': 'Board controls' },
      el('label', { class: 'field', for: 'ctrl-search' },
        el('span', { class: 'sub' }, 'Search'),
        searchInput
      ),
      el('label', { class: 'field', for: 'ctrl-category' },
        el('span', { class: 'sub' }, 'Category'),
        categorySelect
      ),
      el('label', { class: 'field', for: 'ctrl-chain' },
        el('span', { class: 'sub' }, 'Chain'),
        chainSelect
      ),
      el('label', { class: 'field', for: 'ctrl-tvl' },
        el('span', { class: 'sub' }, 'Min TVL'),
        tvlSelect
      ),
      watchlistCheck,
      el('div', { class: 'tabs', role: 'group', 'aria-label': 'Board view' }, preBtn, liveBtn),
      el('div', { class: 'count' }, countText)
    );
  }

  function sortHeader(key, label, isNum) {
    var active = state.sort === key;
    var indicator = active ? (state.dir === -1 ? ' v' : ' ^') : '';
    var ariaSort = active ? (state.dir === -1 ? 'descending' : 'ascending') : 'none';

    return el('th', {
      scope: 'col',
      class: isNum ? 'num' : '',
      'aria-sort': ariaSort
    },
      el('button', {
        type: 'button',
        onclick: function () {
          if (state.sort === key) {
            state.dir = state.dir * -1;
          } else {
            state.sort = key;
            state.dir = key === 'name' ? 1 : -1;
          }
          render();
        }
      }, label + indicator)
    );
  }

  function pctClass(val) {
    if (val === null || val === undefined || isNaN(val) || val === 0) {
      return 'num';
    }
    return val > 0 ? 'num pos' : 'num neg';
  }

  function boardTable(filteredList) {
    var list = sortedRows(filteredList);

    if (list.length === 0) {
      return el('section', { class: 'panel' },
        el('div', { class: 'empty' },
          el('h2', null, 'No protocol matches that filter'),
          el('p', null, 'Clear the search or pick another category to see the board again.'),
          el('button', {
            type: 'button',
            class: 'primary',
            onclick: resetFilters
          }, 'Clear filters')
        )
      );
    }

    var maxImplied = 1;
    for (var i = 0; i < list.length; i++) {
      if (list[i].implied_value_usd > maxImplied) {
        maxImplied = list[i].implied_value_usd;
      }
    }

    var tbody = el('tbody');
    for (var j = 0; j < list.length; j++) {
      (function (r) {
        var chainsText = r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'multi-chain';
        var barPct = Math.max(3, Math.round((r.implied_value_usd / maxImplied) * 100));
        var tr = el('tr', {
          tabindex: '0',
          'data-slug': r.slug,
          'data-selected': state.selected === r.slug ? 'true' : null,
          onclick: function () {
            openDetail(r.slug);
          },
          onkeydown: function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openDetail(r.slug);
            }
          }
        },
          el('td', { class: 'num' }, String(r.rank)),
          el('td', { class: 'name' },
            el('b', null, r.name),
            el('span', { class: 'sub' }, r.category + ' on ' + chainsText)
          ),
          el('td', { class: 'num' }, fmtUsd(r.tvl_usd)),
          el('td', { class: pctClass(r.change_7d) }, fmtPct(r.change_7d)),
          el('td', { class: 'num' }, fmtAge(r.age_days)),
          el('td', { class: 'num' },
            el('div', { class: 'implied' },
              el('span', { class: 'bar', 'aria-hidden': 'true' },
                el('i', { style: 'width:' + barPct + '%' })
              ),
              el('span', { class: 'num' }, fmtUsd(r.implied_value_usd))
            )
          ),
          el('td', null,
            el('span', { class: 'status' }, '● no token')
          )
        );
        tbody.appendChild(tr);
      })(list[j]);
    }

    return el('section', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', null, 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.'),
          el('thead', null,
            el('tr', null,
              sortHeader('implied', 'Rank', true),
              sortHeader('name', 'Protocol', false),
              sortHeader('tvl', 'TVL', true),
              sortHeader('growth', '7d', true),
              sortHeader('age', 'Age', true),
              sortHeader('implied', 'Implied value', true),
              el('th', { scope: 'col' }, 'Token')
            )
          ),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    var list = DATA.live || [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      var chainsText = r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'multi-chain';
      tbody.appendChild(
        el('tr', null,
          el('td', null, 'live'),
          el('td', { class: 'name' },
            el('b', null, r.name),
            el('span', { class: 'sub' }, r.category + ' on ' + chainsText)
          ),
          el('td', { class: 'num' }, fmtUsd(r.tvl_usd)),
          el('td', { class: pctClass(r.change_7d) }, fmtPct(r.change_7d)),
          el('td', { class: 'num' }, fmtUsd(r.mcap_usd)),
          el('td', null,
            el('span', { class: 'status live' }, 'already trades')
          )
        )
      );
    }

    return el('section', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', null, 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.'),
          el('thead', null,
            el('tr', null,
              el('th', { scope: 'col' }, 'Status'),
              el('th', { scope: 'col' }, 'Protocol'),
              el('th', { scope: 'col', class: 'num' }, 'TVL'),
              el('th', { scope: 'col', class: 'num' }, '7d'),
              el('th', { scope: 'col', class: 'num' }, 'Market cap'),
              el('th', { scope: 'col' }, 'Token')
            )
          ),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var formulaText =
      'implied = round( tvl_usd x ' + m.base_multiple + ' x cat_multiple x (1 + clamp(change_7d, ' +
      m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' +
      m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days +
      ' x ' + m.maturity_range + ') x (1 + 0.01 x min(chains - 1, 10)) )';

    var calSorted = (DATA.calibration || []).slice().sort(function (a, b) {
      var diff = b.multiple - a.multiple;
      if (diff !== 0) {
        return diff;
      }
      return a.category < b.category ? -1 : a.category > b.category ? 1 : 0;
    });

    var calBody = el('tbody');
    for (var i = 0; i < calSorted.length; i++) {
      var c = calSorted[i];
      var med = c.median_multiple === null || c.median_multiple === undefined
        ? '—'
        : c.median_multiple.toFixed(3);
      calBody.appendChild(
        el('tr', null,
          el('td', null, c.category),
          el('td', { class: 'num' }, String(c.live_count)),
          el('td', { class: 'num' }, med),
          el('td', { class: 'num' }, c.multiple.toFixed(4))
        )
      );
    }

    return el('section', { class: 'panel model' },
      el('h2', null, 'How implied value is computed'),
      el('p', { class: 'sub' },
        'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.'
      ),
      el('div', { class: 'formula' }, formulaText),
      el('p', { class: 'sub' },
        'The category multiple is calibrated on this same snapshot: for each category, the median market-cap-to-TVL ratio of its live-token protocols, shrunk toward the global median ' +
        DATA.global_median.toFixed(4) +
        ' (six pseudo-observations) and clamped to 0.08–0.80. Categories with no live protocols use the global median. Age is the time since the protocol was first listed; an unknown age uses ' +
        m.unknown_age_days + ' days.'
      ),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'cal' },
          el('thead', null,
            el('tr', null,
              el('th', { scope: 'col' }, 'Category'),
              el('th', { scope: 'col', class: 'num' }, 'Live n'),
              el('th', { scope: 'col', class: 'num' }, 'Live median'),
              el('th', { scope: 'col', class: 'num' }, 'Multiple')
            )
          ),
          calBody
        )
      )
    );
  }

  function methodPanel() {
    var floorM = DATA.floor_usd / 1e6;
    return el('section', { class: 'panel method' },
      el('h2', null, 'What this board is — and is not'),
      el('p', null,
        'The snapshot is DefiLlama\'s protocol index as of ' + DATA.as_of +
        ', frozen: every run reads the same bytes. The watchlist is the floor, never the ceiling: ' +
        DATA.watchlist_size + ' protocols at or above $' + floorM +
        'M of TVL with no token on record, plus every other rankable pre-token protocol below it.'
      ),
      el('p', null,
        'A protocol is called pre-token when its record carries no market cap, no CoinGecko id and no symbol. That is what the record says, never proof it has no token. Wrapped, staked and bridged products of a token that already trades, centralised exchanges and versioned pools are set aside (' +
        DATA.excluded_size + ' of them) and never ranked: their token already trades.'
      ),
      el('p', null,
        'Implied value is the entry\'s own model, never a price and never a prediction of whether or when a token is issued. Farm plans are generic DeFi steps derived from the protocol\'s category, chains, TVL and age; they are not financial advice.'
      )
    );
  }

  function foot() {
    return el('footer', { class: 'foot' },
      'Built from the sealed DefiLlama snapshot ' + DATA.as_of + ' · ' + DATA.model_version +
      ' model · Implied values are estimates, not prices. A board that ranks nothing by value is not a ranking: every row carries its own number.'
    );
  }

  function render() {
    var active = document.activeElement;
    var activeId = active && active.id && app.contains(active) ? active.id : null;
    var selStart = null;
    var selEnd = null;
    if (activeId && typeof active.selectionStart === 'number') {
      selStart = active.selectionStart;
      selEnd = active.selectionEnd;
    }

    var filtered = rows();
    var shell = el('div', { class: 'shell' },
      header(),
      lede()
    );

    if (state.tab === 'pre-token') {
      shell.appendChild(spotlight());
    }

    shell.appendChild(controls(filtered.length));

    if (state.tab === 'pre-token') {
      shell.appendChild(boardTable(filtered));
      shell.appendChild(modelPanel());
      shell.appendChild(methodPanel());
    } else {
      shell.appendChild(liveTable());
    }

    shell.appendChild(foot());

    while (app.firstChild) {
      app.removeChild(app.firstChild);
    }
    app.appendChild(shell);

    if (!dialog.parentNode) {
      document.body.appendChild(dialog);
    }

    app.setAttribute('aria-busy', 'false');

    if (activeId) {
      var restored = document.getElementById(activeId);
      if (restored) {
        restored.focus();
        if (selStart !== null && typeof restored.setSelectionRange === 'function') {
          try {
            restored.setSelectionRange(selStart, selEnd);
          } catch (err) {
            // Selection range unsupported on this input type.
          }
        }
      }
    }

    if (state.selected) {
      openDetail(state.selected);
    } else if (dialog.open) {
      closeDetail();
    }
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) {
      closeDetail();
    }
  });

  window.addEventListener('hashchange', function () {
    readHash();
    render();
  });

  readHash();
  render();
})();

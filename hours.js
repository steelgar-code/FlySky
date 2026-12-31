// FlySky — the Hours view: the short answer for one hour on top, then one table
// with the hours across and the factors down. It draws what the forecast view has
// already worked out (processed.flight, icing) and asks for nothing of its own. Under the
// table: the chart of a name tapped, the flight windows and the cloud by height.
// It shares index.html's globals: state, processed, t(), selectHour(), nowIndex() …

const HOURS_STEP_FROM = 72;   // windows from this long on: 3-hour columns
const HOURS_STEP = 3;
const HOURS_TINT = { good: '38', marginal: '4d', bad: '8c', none: '40' };   // alpha over the card
let hoursIcingOpen = false;
let hoursOpen = '';           // the name opened under the table: a chart's parameter, 'icing' or 'temp'
let hoursPlanOpen = loadFromStorage('flysky_hours_plan_open', false) === true;
let hoursKey = '';            // place, window and mode the table was last drawn for

// Columns: lists of hour indexes. 3-hour columns begin at 00, 03, 06 …, so the
// first and the last one can be shorter.
function hoursColumns(hours) {
    const step = hours.length >= HOURS_STEP_FROM ? HOURS_STEP : 1, cols = [];
    let last = '';
    hours.forEach((h, i) => {
        const key = h.time.slice(0, 10) + '|' + Math.floor(Number(h.time.slice(11, 13)) / step);
        if (key === last) cols[cols.length - 1].push(i);
        else { cols.push([i]); last = key; }
    });
    return cols;
}

// The hour that stands for a column: the worst verdict, then the most members / models against it.
function hoursWorst(hours, col) {
    const against = h => (h.agree ? h.agree.shares.bad * 2 + h.agree.shares.marginal : 0);
    return col.reduce((a, i) => {
        const d = FLIGHT_RANK[hours[i].status] - FLIGHT_RANK[hours[a].status];
        return d > 0 || (d === 0 && against(hours[i]) > against(hours[a]) + 1e-9) ? i : a;
    }, col[0]);
}

// The same for one factor: the worst check, then the worst value.
function hoursWorstOf(hours, col, key) {
    const val = i => hours[i].values[key], known = i => Number.isFinite(val(i));
    const rank = i => FLIGHT_RANK[hours[i].checks[key] || 'none'];
    return col.reduce((a, i) => {
        const d = rank(i) - rank(a);
        const worse = known(i) && (!known(a) || (LOWER_IS_WORSE.has(key) ? val(i) < val(a) : val(i) > val(a)));
        return d > 0 || (d === 0 && worse) ? i : a;
    }, col[0]);
}

function hoursUnit(key) {
    return key === 'rain' || key === 'cloud' ? '%' : unitLabel(PARAMS.find(p => p.key === (key === 'vis' ? 'visibility' : 'wind_speed_10m')));
}

function hoursValue(h, key) {
    const v = h.values[key];
    // A cloud ceiling up to the flight altitude: its height instead of the percentage.
    if (key === 'cloud' && h.cloudLayers && h.cloudLayers.state === 'ceiling') return { text: `${h.cloudLayers.base} ${t('nowTile_ceilingUnit')}`, small: true };
    if (!Number.isFinite(v)) return { text: '–' };
    return { text: key === 'rain' || key === 'cloud' ? nowTileValue(key, v).v.replace('%', '') : nowTileValue(key, v).v };
}

function hoursTableHtml(hours) {
    const cols = hoursColumns(hours), loc = state.location;
    const dayOf = c => hours[c[0]].time.slice(0, 10);
    const cls = k => (k > 0 && dayOf(cols[k]) !== dayOf(cols[k - 1]) ? ' hv-day' : '');
    const row = (attr, head, cell) => `<tr ${attr}>${head}${cols.map((c, k) => cell(c, k)).join('')}</tr>`;
    const name = (attr, label, unit, title) => `<th scope="row"><button type="button" ${attr} aria-expanded="false" aria-controls="hoursChart" title="${escapeHtml(title)}">${escapeHtml(label)}${unit ? ` <small>${escapeHtml(unit)}</small>` : ''}<i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button></th>`;
    const plain = (label, title) => `<th scope="row"><span title="${escapeHtml(title || '')}">${escapeHtml(label)}</span></th>`;
    const td = (k, style, title, body, extra = '') => `<td data-c="${k}" class="${cls(k).trim()}" style="${style}" title="${escapeHtml(title)}"${extra}>${body}</td>`;

    // Days over the hours; a narrow one gets the weekday alone.
    const days = [];
    cols.forEach(c => { const d = dayOf(c); if (days.length && days[days.length - 1].d === d) days[days.length - 1].n++; else days.push({ d, n: 1 }); });
    const dayRow = `<tr class="hv-days"><th></th>${days.map((x, i) => `<td colspan="${x.n}" class="${i ? 'hv-day' : ''}"><span>${escapeHtml(x.n > 2 ? formatDayLabel(x.d + 'T00:00') : x.n > 1 || !i ? formatTime(x.d + 'T00:00', { weekday: 'short' }) : '')}</span></td>`).join('')}</tr>`;

    const hourRow = `<tr class="hv-hours"><th></th>${cols.map((c, k) => {
        const from = hours[c[0]].time, to = addHoursToLocal(hours[c[c.length - 1]].time, 1), w = hours[hoursWorst(hours, c)];
        const light = loc ? dayNightGradient(from, to) : 'transparent';
        return `<th scope="col" data-c="${k}" class="${cls(k).trim()}"><button type="button" tabindex="-1" aria-label="${escapeHtml(`${formatDayHour(from)}–${formatHour(to)}: ${t(FLIGHT_STATUS[w.status].labelKey)}`)}">${escapeHtml(from.slice(11, 13))}</button><i style="background: ${light}" title="${escapeHtml(t('dayNightTitle'))}"></i></th>`;
    }).join('')}</tr>`;

    const icon = { good: 'fa-check', marginal: 'fa-exclamation', bad: 'fa-xmark', none: 'fa-question' };
    const verdictRow = row('data-hv="verdict"', plain(t('hoursVerdict')), (c, k) => {
        const h = hours[hoursWorst(hours, c)], st = FLIGHT_STATUS[h.status];
        return td(k, `background: ${st.color}`, [formatDayHour(h.time), t(st.labelKey), confText(h)].filter(Boolean).join(' · '), `<i class="fa-solid ${icon[h.status]}"></i>`, ` data-st="${h.status}"`);
    });
    const c = st => FLIGHT_STATUS[st].color;
    const votesRow = !hours.some(h => h.agree) ? '' : row('data-hv="votes"', plain(t('hoursVotes'), t(state.mode === 'ensemble' ? 'hoursVotesMembers' : 'hoursVotesModels')), (col, k) => {
        const a = hours[hoursWorst(hours, col)].agree;
        if (!a) return td(k, '', t('flightNoData'), '');
        const g = a.shares.good * 100, m = g + a.shares.marginal * 100;
        return td(k, `background: linear-gradient(to top, ${c('good')} 0 ${g}%, ${c('marginal')} ${g}% ${m}%, ${c('bad')} ${m}% 100%)`, confSplitText(a), '');
    });
    const rows = NOW_TILES.map(tile => row(`data-hv="${tile.key}"`,
        name(`data-hv-chart="${tile.chart}"`, t(tile.labelKey), hoursUnit(tile.key), `${paramTitle(PARAMS.find(p => p.key === tile.chart))} · ${t('gotoChart')}`),
        (col, k) => {
            const i = hoursWorstOf(hours, col, tile.key), h = hours[i], st = h.checks[tile.key] || 'none', v = hoursValue(h, tile.key);
            const tip = [formatDayHour(h.time), Number.isFinite(h.values[tile.key]) ? flightFactorText(tile.key, h.values[tile.key], h) : t('flightNoData'), nowTileRange(tile.key, i)].filter(Boolean).join(' · ');
            return td(k, `background: ${c(st)}${HOURS_TINT[st]}`, tip, v.small ? `<span class="hv-small">${escapeHtml(v.text)}</span>` : escapeHtml(v.text), ` data-st="${st}"`);
        })).join('');

    let icing = '';
    if (icingOn() && ICING.result) {
        const rank = i => { const hr = icingHour(hours[i].time); return hr ? ICING_RANK[hr.state] : -1; };
        icing = row('data-hv="icing"', name('data-hv-icing="icing"', t('icingTitle'), '', t('icingDetailsLink')), (col, k) => {
            const i = col.reduce((a, x) => (rank(x) > rank(a) ? x : a), col[0]), hr = icingHour(hours[i].time), st = hr ? hr.state : 'unknown';
            const signs = st === 'red' || st === 'marginal', one = hr && st !== 'unknown' && hr.combined.known < hr.combined.total;
            const bg = st === 'unknown' ? icingFill(st) : `${one ? ICING_ONE_MODEL + ', ' : ''}linear-gradient(${icingColor(st)}${signs ? (st === 'red' ? '8c' : '4d') : '30'} 0 100%)`;
            return td(k, `background: ${bg};${icingLead(hours[i].time) > ICING_FAR_H ? ' opacity: 0.5;' : ''}`, `${formatDayHour(hours[i].time)} · ${hr ? icingSummary(hr) : t('icingState_unknown')}`,
                signs ? '<i class="fa-solid fa-snowflake"></i>' : st === 'none' ? '–' : '', ` data-st="${st}"`);
        });
        const temp = i => icingTempAt(hours[i].time);
        if (hours.some((h, i) => temp(i) !== null)) icing += row('data-hv="temp"', name('data-hv-icing="temp"', t('hoursTemp'), '°C', t('icingTempTitle')), (col, k) => {
            const v = col.map(temp).filter(x => x !== null);
            const lo = v.length ? Math.min(...v) : null, digits = lo !== null && Math.abs(lo) >= 9.95 ? 0 : 1;
            return td(k, '', lo === null ? t('flightNoData') : fmtTemp(lo), lo === null ? '–' : (lo < 0 ? '−' : '') + escapeHtml(Math.abs(lo).toLocaleString(currentLang, { minimumFractionDigits: digits, maximumFractionDigits: digits })));
        });
    }
    return `<table class="hv-table" style="--hv-n: ${cols.length}; --hv-min: ${cols.length > 8 ? 36 : 29}px"><thead>${dayRow}${hourRow}</thead><tbody>${verdictRow}${votesRow}${rows}${icing}</tbody></table>`;
}

// The next suitable window; without one, the first uncertain stretch too.
function hoursNextHtml(hours) {
    const slots = computePlan(hours, state.minSlotHours);
    if (slots.some(sl => sl.status === 'good')) return nowNextHtml(hours);
    const none = `<i class="fa-regular fa-clock hv-ico" style="color: #94a3b8"></i>${escapeHtml(t('nowNoSuitable', { window: windowLabel(state.window) }))}`;
    const i = slots.findIndex(sl => sl.status === 'marginal');
    if (i < 0) return none;
    const span = slotSpan(slots, i, hours), conf = slots[i].confidence;
    return `${none} <span data-hv-uncertain style="color: ${FLIGHT_STATUS.marginal.color}">${escapeHtml(t('hoursUncertain', { when: span.when, n: windowLabel(span.n) }))}</span>${conf ? ` <span class="text-slate-400">· ${escapeHtml(confShort(conf, 'marginal'))}</span>` : ''}`;
}

// Icing in one line; a tap opens the layers and the "not in the verdict" warning.
function hoursIcingHtml(h) {
    if (!icingOn()) return '';
    const hr = icingHour(h.time), signs = hr && (hr.state === 'red' || hr.state === 'marginal');
    const flagged = !icingVerdictOn() ? icingStrongAt(h.time) : null;
    const more = [flagged ? `<p class="font-semibold text-rose-300">${escapeHtml(t('icingFlagLine_' + flagged))}</p>` : '',
        hr && icingLayerText(hr) ? `<p>${escapeHtml(icingLayerText(hr))}</p>` : '',
        hr && icingLead(h.time) > ICING_FAR_H ? `<p>${escapeHtml(t('icingFar'))}</p>` : ''].join('');
    const line = `<i class="fa-solid fa-snowflake hv-ico" style="color: ${hr ? icingInk(hr.state) : '#94a3b8'}"></i><span class="${signs ? 'font-semibold' : ''}" style="color: ${hr ? icingInk(hr.state) : '#94a3b8'}">${escapeHtml(`${t('icingTitle')}: ${hr ? icingSummary(hr) : icingStatusText()}`)}</span>${signs && !icingVerdictOn() ? ` <span data-hv-notcounted class="text-amber-300">· ${escapeHtml(t('hoursNotCounted'))}</span>` : ''}`;
    if (!more) return `<div data-hv-icingline>${line}</div>`;
    return `<div data-hv-icingline><button type="button" data-hv-more class="text-left w-full" aria-expanded="${hoursIcingOpen}">${line} <i class="fa-solid fa-chevron-${hoursIcingOpen ? 'up' : 'down'} text-[10px] text-slate-500"></i></button>${hoursIcingOpen ? `<div class="mt-1 pl-5 text-xs text-slate-400 space-y-1">${more}</div>` : ''}</div>`;
}

function renderHoursAnswer() {
    const el = document.getElementById('hoursMain'), f = processed && processed.flight, hours = f ? f.hours : [];
    const i = nowIndex(), h = hours[i];
    if (!h) {
        el.innerHTML = `<p class="text-sm text-slate-400">${escapeHtml(state.loading ? t('loading') : t('statNoData'))}</p>`;
        return;
    }
    const btn = (attr, icon, label, title, look) => `<button type="button" ${attr} class="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition ${look}" title="${escapeHtml(title)}"><i class="fa-solid ${icon}"></i>${escapeHtml(label)}</button>`;
    el.innerHTML = `<div class="flex items-start justify-between gap-2">
            <div class="min-w-0">${nowVerdictHtml(h, i === 0)}</div>
            <div class="shrink-0 flex items-center gap-1.5">
                ${i ? btn('data-hv-now', 'fa-rotate-left', t('nowBack'), t('nowBackTitle'), 'bg-cyan-500/15 hover:bg-cyan-500/30 text-cyan-300') : ''}
                ${btn(`data-hv-map="${escapeHtml(h.time)}"`, 'fa-satellite', t('flightOnMap'), t('flightOnMapTitle'), 'bg-slate-800 hover:bg-slate-700 text-slate-300')}
            </div>
        </div>
        ${nowLimitingHtml(h, f)}
        ${hoursIcingHtml(h)}
        <div data-hv-next>${hoursNextHtml(hours)}</div>`;
}

// Marks the selected hour's column (and brings it into view when asked).
function markHoursColumn(reveal) {
    const hours = processed && processed.flight ? processed.flight.hours : [], box = document.getElementById('hoursScroll');
    if (!hours.length) return;
    const i = nowIndex(), k = hoursColumns(hours).findIndex(c => c.includes(i));
    box.querySelectorAll('[data-c]').forEach(el => el.classList.toggle('hv-sel', Number(el.dataset.c) === k));
    box.querySelectorAll('thead [data-c] button').forEach(b => {
        const on = Number(b.parentElement.dataset.c) === k;
        b.tabIndex = on ? 0 : -1;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const head = reveal && box.querySelector(`thead [data-c="${k}"]`);
    if (!head) return;
    const names = box.querySelector('tbody th').offsetWidth, left = head.offsetLeft - names, right = head.offsetLeft + head.offsetWidth - box.clientWidth;
    if (box.scrollLeft > left) box.scrollLeft = left;
    else if (box.scrollLeft < right) box.scrollLeft = right;
}

// Another hour: the answer above can change its height, but the table (and what is
// under the finger) stays where it is.
function renderHoursSelection() {
    const hours = processed.flight.hours, main = document.getElementById('hoursMain');
    const table = document.getElementById('hoursTableCard'), page = document.getElementById('forecastView'), top = table.getBoundingClientRect().top;
    main.style.minHeight = `${main.offsetHeight}px`;   // it only grows until the next forecast
    renderHoursAnswer();
    renderNowCheck();
    const d = table.getBoundingClientRect().top - top;
    if (d) page.scrollTop += d;
    markHoursColumn(true);
    if (hoursOpen === 'icing') renderIcingHour();
    else if (hoursOpen === 'temp') renderTempHour();
    else if (hoursOpen) applyChartHour(hoursOpen);
    renderCloudHour();
}

// ---- Blocks of the forecast view shown here: moved, not copied, so both views have the
// same ones. A comment keeps each one's place for the way back.
const hoursHomes = new Map();
function borrowForHours(el, slot) {
    if (!el || el.parentNode === slot) return;
    if (!hoursHomes.has(el)) { const home = document.createComment('in the Hours view'); el.before(home); hoursHomes.set(el, home); }
    slot.append(el);
}

function returnHoursPart(el) {
    const home = hoursHomes.get(el);
    if (home) { home.replaceWith(el); hoursHomes.delete(el); }
}

function returnHoursParts() {
    [...hoursHomes.keys()].forEach(returnHoursPart);
    PARAMS.forEach(p => { delete chartHour[p.key]; });
}

// The chart of the name tapped (or the icing or temperature section), under the table.
function renderHoursChart() {
    const slot = document.getElementById('hoursChartSlot'), hours = processed && processed.flight ? processed.flight.hours : [];
    if (!hours.length || ((hoursOpen === 'icing' || hoursOpen === 'temp') && !(icingOn() && ICING.result))) hoursOpen = '';
    const param = PARAMS.find(p => p.key === hoursOpen);
    const el = hoursOpen === 'icing' || hoursOpen === 'temp' ? document.getElementById(`${hoursOpen}Section`) : param ? document.getElementById(`chartWrap-${param.key}`) : null;
    [...slot.children].forEach(x => { if (x !== el) returnHoursPart(x); });
    document.getElementById('hoursChart').classList.toggle('hidden', !el);
    document.body.classList.toggle('hours-chart', !!param);
    document.querySelectorAll('#hoursScroll tbody th button').forEach(b => b.setAttribute('aria-expanded', String(!!hoursOpen && (b.dataset.hvChart || b.dataset.hvIcing) === hoursOpen)));
    const limits = document.getElementById('hoursLimits');
    limits.classList.toggle('hidden', !param || !chartLimits(param).length);
    limits.textContent = t('hoursLimits');
    if (!el) return;
    borrowForHours(el, slot);
    if (param) renderChart(param);
    else { renderIcingSection(hours); renderFlightAxis(); renderDayMarks(); }
}

function toggleHoursChart(key) {
    const box = document.getElementById('hoursChart');
    hoursOpen = hoursOpen === key ? '' : key;
    renderHoursChart();
    if (!hoursOpen) return;
    const room = document.getElementById('forecastView').clientHeight - 120;   // above the bottom bar
    box.scrollIntoView({ behavior: 'smooth', block: box.offsetHeight > room ? 'start' : 'end' });
}

function setHoursPlanOpen(open) {
    hoursPlanOpen = open;
    saveToStorage('flysky_hours_plan_open', open);
    renderPlanner();
}

function renderHours() {
    const f = processed && processed.flight, hours = f ? f.hours : [];
    renderFlightSun();
    renderNowCheck();
    document.getElementById('hoursMain').style.minHeight = '';
    renderHoursAnswer();
    ensureChartCards();
    borrowForHours(document.getElementById('plannerSection'), document.getElementById('hoursPlans'));
    borrowForHours(document.getElementById('cloudH'), document.getElementById('hoursClouds'));
    renderPlanner();
    renderCloudHeights();
    const box = document.getElementById('hoursScroll'), left = box.scrollLeft;
    document.getElementById('hoursTableCard').classList.toggle('hidden', !hours.length);
    box.innerHTML = hours.length ? hoursTableHtml(hours) : '';
    renderHoursChart();
    if (!hours.length) return;
    const step = hours.length >= HOURS_STEP_FROM;
    document.getElementById('hoursNote').textContent = (step ? t('hoursNoteStep') + ' ' : '') + t('hoursNote');
    const key = `${locationKey(state.location)}|${state.window}`;
    box.scrollLeft = key === hoursKey ? left : 0;
    markHoursColumn(key !== hoursKey);
    hoursKey = key;
}

function setupHours() {
    document.getElementById('hoursMain').addEventListener('click', e => {
        if (e.target.closest('[data-hv-now]')) { selectHour(0); return; }
        const map = e.target.closest('[data-hv-map]');
        if (map) { openMapAt(map.dataset.hvMap); return; }
        if (e.target.closest('[data-hv-more]')) { hoursIcingOpen = !hoursIcingOpen; renderHoursAnswer(); document.querySelector('[data-hv-more]').focus({ preventScroll: true }); }
    });
    const box = document.getElementById('hoursScroll');
    box.addEventListener('click', e => {
        const hours = processed && processed.flight ? processed.flight.hours : [];
        if (!hours.length) return;
        const chart = e.target.closest('[data-hv-chart]');
        if (chart) { toggleHoursChart(chart.dataset.hvChart); return; }
        const own = e.target.closest('[data-hv-icing]');
        if (own) { toggleHoursChart(own.dataset.hvIcing); return; }
        const cell = e.target.closest('[data-c]');
        if (cell) selectHour(hoursWorst(hours, hoursColumns(hours)[Number(cell.dataset.c)]));
    });
    document.getElementById('btnHoursChartClose').addEventListener('click', () => {
        const name = box.querySelector('tbody th button[aria-expanded="true"]');
        toggleHoursChart(hoursOpen);
        if (name) name.focus({ preventScroll: true });
    });
    box.addEventListener('keydown', e => {
        const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], th = e.target.closest('thead [data-c]');
        if (!d || !th) return;
        e.preventDefault();
        const hours = processed.flight.hours, cols = hoursColumns(hours), k = Number(th.dataset.c) + d;
        if (!cols[k]) return;
        selectHour(k ? hoursWorst(hours, cols[k]) : 0);
        box.querySelector(`thead [data-c="${k}"] button`).focus({ preventScroll: true });
    });
}

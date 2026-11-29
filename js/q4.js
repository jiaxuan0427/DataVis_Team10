(() => {
  'use strict';

  const view = document.querySelector('#view-q4');
  const frame = document.querySelector('#q4-chart-frame');
  const svg = d3.select('#q4-chart');
  const legendSvg = d3.select('#q4-legend-svg');
  const tooltip = document.querySelector('#q4-tooltip');
  const status = document.querySelector('#q4-status');
  const roadFilter = document.querySelector('#q4-road-filter');
  const ageFilter = document.querySelector('#q4-age-filter');
  const resetButton = document.querySelector('#q4-reset');
  const selectionInfo = document.querySelector('#q4-selection-info');
  const numberFormat = d3.format(',d');
  const csvPath = 'data/Q4 Age and road-user patterns Heatmap.csv';
  const motionDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420;
  let data = [];
  let ages = [];
  let roads = [];
  let topThree = [];
  let fullScale;
  let selectedCellKey = null;
  let hasRendered = false;
  let resizeFrame = 0;

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  function ageSort(a, b) {
    const start = (value) => Number(value.match(/^\d+/)?.[0] ?? Infinity);
    return start(a) - start(b) || a.localeCompare(b);
  }

  function validate(rows) {
    if (!rows.length) throw new Error('The Q4 CSV is empty.');
    const columns = ['Age group', 'Road user', 'Sum(Hospitalisations)'];
    columns.forEach((column) => { if (!(column in rows[0])) throw new Error(`Missing required column “${column}”.`); });
    const valid = [];
    rows.forEach((row, index) => {
      const age = row['Age group']?.trim();
      const road = row['Road user']?.trim();
      const raw = row['Sum(Hospitalisations)']?.trim();
      if (age === 'Missing') return;
      const count = raw === '' ? NaN : Number(raw);
      if (!age || !road || !Number.isFinite(count) || count < 0) {
        throw new Error(`Invalid age group, road-user category or hospitalisation count on CSV row ${index + 2}.`);
      }
      valid.push({ age, road, count });
    });
    if (!valid.length) throw new Error('The CSV has no valid age-group records.');
    const keys = new Set();
    valid.forEach((row) => {
      const key = `${row.age}\u0000${row.road}`;
      if (keys.has(key)) throw new Error(`Duplicate age-group and road-user combination: ${row.age}, ${row.road}.`);
      keys.add(key);
    });
    return valid;
  }

  function populateFilters() {
    ages = [...new Set(data.map((row) => row.age))].sort(ageSort);
    roads = [...new Set(data.map((row) => row.road))].sort((a, b) => a.localeCompare(b));
    ages.forEach((age) => ageFilter.add(new Option(age, age)));
    roads.forEach((road) => roadFilter.add(new Option(road, road)));
  }

  function updateSummaries() {
    const total = d3.sum(data, (row) => row.count);
    const highest = d3.greatest(data, (row) => row.count);
    const byAge = d3.rollups(data, (rows) => d3.sum(rows, (row) => row.count), (row) => row.age)
      .map(([age, count]) => ({ age, count })).sort((a, b) => b.count - a.count);
    const byRoad = d3.rollups(data, (rows) => d3.sum(rows, (row) => row.count), (row) => row.road)
      .map(([road, count]) => ({ road, count })).sort((a, b) => b.count - a.count);
    topThree = [...data].sort((a, b) => b.count - a.count || ageSort(a.age, b.age) || a.road.localeCompare(b.road)).slice(0, 3);
    fullScale = d3.scaleSequentialSqrt().domain([0, d3.max(data, (row) => row.count) || 1])
      .interpolator(d3.interpolateRgbBasis(['#dcebd9', '#a6cca1', '#65a56d', '#2e784b', '#0b4a2b']));
    renderLegend();

    document.querySelector('#q4-total').textContent = numberFormat(total);
    document.querySelector('#q4-highest').textContent = `${highest.age} · ${highest.road}`;
    document.querySelector('#q4-highest-count').textContent = numberFormat(highest.count);
    document.querySelector('#q4-highest-detail').textContent = `${highest.age} age group · ${highest.road}`;
    document.querySelector('#q4-top-list').replaceChildren(...topThree.map((row, index) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'q4-top-button';
      button.dataset.age = row.age;
      button.dataset.road = row.road;
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', `Show ${row.age}, ${row.road}: ${numberFormat(row.count)} hospitalisations`);
      const rank = document.createElement('span'); rank.className = 'q4-rank'; rank.textContent = `0${index + 1}`;
      const copy = document.createElement('span'); copy.className = 'q4-top-copy';
      const combination = document.createElement('strong'); combination.textContent = `${row.age} · ${row.road}`;
      const count = document.createElement('small'); count.textContent = `${numberFormat(row.count)} hospitalisations`;
      copy.append(combination, count);
      button.append(rank, copy);
      button.addEventListener('click', () => selectCombination(row));
      item.append(button);
      return item;
    }));
    const insights = [
      `The ${byAge[0].age} age group has the highest overall count (${numberFormat(byAge[0].count)} hospitalisations).`,
      `${byRoad[0].road} has the highest overall road-user count (${numberFormat(byRoad[0].count)} hospitalisations).`,
      `The largest observed combination is ${highest.age} and ${highest.road}, with ${numberFormat(highest.count)} hospitalisations.`,
      `Age-group totals range from ${numberFormat(byAge.at(-1).count)} (${byAge.at(-1).age}) to ${numberFormat(byAge[0].count)} (${byAge[0].age}); these are recorded counts, not population-adjusted rates.`
    ];
    document.querySelector('#q4-insights').replaceChildren(...insights.map((text) => {
      const item = document.createElement('li'); item.textContent = text; return item;
    }));
  }

  function rowKey(row) { return `${row.age}\u0000${row.road}`; }

  function selectCombination(row) {
    selectedCellKey = rowKey(row);
    selectionInfo.textContent = `Selected: ${row.age} · ${row.road} — ${numberFormat(row.count)} hospitalisations.`;
    selectionInfo.hidden = false;
    updateTopListSelection();
    renderChart();
    const node = svg.selectAll('.q4-cell').filter((datum) => rowKey(datum) === selectedCellKey).node();
    if (node) showTooltipForCell(row, node);
    else hideTooltip();
  }

  function updateTopListSelection() {
    d3.select('#q4-top-list').selectAll('.q4-top-button').each(function() {
      const selected = this.dataset.age === selectedCellKey?.split('\u0000')[0]
        && this.dataset.road === selectedCellKey?.split('\u0000')[1];
      d3.select(this).classed('q4-top-button-selected', selected).attr('aria-pressed', String(selected));
    });
  }

  function renderLegend() {
    const width = 230;
    const height = 48;
    const max = fullScale.domain()[1];
    const gradientId = 'q4-legend-gradient';
    legendSvg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);
    const defs = legendSvg.selectAll('defs').data([null]).join('defs');
    const gradient = defs.selectAll(`#${gradientId}`).data([null]).join('linearGradient')
      .attr('id', gradientId).attr('x1', '0%').attr('x2', '100%').attr('y1', '0%').attr('y2', '0%');
    gradient.selectAll('stop').data(d3.range(0, 1.001, 0.1)).join('stop')
      .attr('offset', (value) => `${value * 100}%`).attr('stop-color', (value) => fullScale(value * max));
    legendSvg.selectAll('.q4-legend-title').data([null]).join('text').attr('class', 'q4-legend-title')
      .attr('x', 0).attr('y', 10).text('Number of Hospitalisations');
    legendSvg.selectAll('.q4-legend-bar').data([null]).join('rect').attr('class', 'q4-legend-bar')
      .attr('x', 0).attr('y', 16).attr('width', width - 10).attr('height', 9).attr('rx', 1).attr('fill', `url(#${gradientId})`);
    const ticks = [0, max];
    legendSvg.selectAll('.q4-legend-value').data(ticks).join('text').attr('class', 'q4-legend-value')
      .attr('x', (value) => value === 0 ? 0 : width - 10).attr('y', 39)
      .attr('text-anchor', (value) => value === 0 ? 'start' : 'end').text(numberFormat);
  }

  function showTooltip(event, row) {
    showTooltipForCell(row, event.currentTarget, event.clientX, event.clientY);
  }

  function showTooltipForCell(row, target, clientX = 0, clientY = 0) {
    const tip = d3.select(tooltip);
    tip.selectAll('strong').data([row]).join('strong').text((datum) => `${datum.age} · ${datum.road}`);
    tip.selectAll('span').data([row]).join('span').text((datum) => `${numberFormat(datum.count)} hospitalisations`);
    tooltip.hidden = false;
    const rect = frame.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const px = Number.isFinite(clientX) && clientX ? clientX - rect.left : targetRect.left + targetRect.width / 2 - rect.left;
    const py = Number.isFinite(clientY) && clientY ? clientY - rect.top : targetRect.top - rect.top;
    tooltip.style.left = `${Math.max(8, Math.min(px + 12, frame.clientWidth - tooltip.offsetWidth - 8))}px`;
    tooltip.style.top = `${Math.max(6, py - tooltip.offsetHeight - 8)}px`;
  }

  function hideTooltip() { tooltip.hidden = true; }

  function renderChart(initial = false, announceState = false) {
    if (!data.length || !frame.clientWidth) return;
    hideTooltip();
    const visibleAges = ageFilter.value === 'all' ? ages : ages.filter((age) => age === ageFilter.value);
    const visibleRoads = roadFilter.value === 'all' ? roads : roads.filter((road) => road === roadFilter.value);
    const visibleRows = data.filter((row) => visibleAges.includes(row.age) && visibleRoads.includes(row.road));
    const selectedRow = visibleRows.find((row) => rowKey(row) === selectedCellKey);
    svg.attr('role', 'group')
      .attr('aria-label', 'Interactive heatmap of recorded hospitalised injuries by age group and road-user category')
      .select('desc')
      .text(`The heatmap contains ${visibleRows.length} observed age and road-user combinations. Rows represent road-user categories; columns represent age groups. Current filters: ${visibleAges.length === ages.length ? 'all age groups' : visibleAges[0]}, and ${visibleRoads.length === roads.length ? 'all road-user categories' : visibleRoads[0]}. ${selectedRow ? `Selected combination: ${selectedRow.age}, ${selectedRow.road}, ${numberFormat(selectedRow.count)} hospitalisations. ` : ''}Each keyboard-focusable cell announces its age group, road-user category, and exact count. These are recorded counts, not population-adjusted rates.`);
    const narrow = frame.clientWidth < 620;
    const margin = { top: 14, right: 12, bottom: 58, left: narrow ? 168 : 226 };
    const cellWidth = Math.max(48, Math.min(84, (frame.clientWidth - margin.left - margin.right) / Math.max(1, visibleAges.length)));
    const plotWidth = Math.max(frame.clientWidth - margin.left - margin.right, visibleAges.length * cellWidth);
    const rowHeight = narrow ? 34 : 38;
    const plotHeight = Math.max(100, visibleRoads.length * rowHeight);
    const width = margin.left + plotWidth + margin.right;
    const height = margin.top + plotHeight + margin.bottom;
    const x = d3.scaleBand().domain(visibleAges).range([0, plotWidth]).padding(0.08);
    const y = d3.scaleBand().domain(visibleRoads).range([0, plotHeight]).padding(0.1);
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);
    const chart = svg.selectAll('.q4-chart-inner').data([null]).join('g').attr('class', 'q4-chart-inner').attr('transform', `translate(${margin.left},${margin.top})`);
    chart.selectAll('.q4-x-axis').data([null]).join('g').attr('class', 'q4-x-axis').attr('transform', 'translate(0,-4)').call(d3.axisTop(x).tickSize(0));
    chart.selectAll('.q4-y-axis').data([null]).join('g').attr('class', 'q4-y-axis').call(d3.axisLeft(y).tickSize(0));
    chart.selectAll('.q4-x-title').data([null]).join('text').attr('class', 'q4-x-title').attr('x', plotWidth / 2).attr('y', -29).attr('text-anchor', 'middle').text('Age group');
    chart.selectAll('.q4-y-title').data([null]).join('text').attr('class', 'q4-y-title').attr('x', -margin.left + 10).attr('y', -2).text('Road-user category');
    const cells = chart.selectAll('.q4-cell').data(visibleRows, (row) => `${row.age}\u0000${row.road}`);
    const enter = cells.enter().append('rect').attr('class', 'q4-cell').attr('rx', 2)
      .attr('x', (row) => x(row.age)).attr('y', (row) => y(row.road)).attr('width', x.bandwidth()).attr('height', y.bandwidth())
      .attr('fill', (row) => fullScale(row.count)).style('opacity', 0);
    enter.merge(cells).attr('tabindex', 0).attr('role', 'graphics-symbol')
      .attr('aria-label', (row) => `${row.age}, ${row.road}: ${numberFormat(row.count)} hospitalisations`)
      .classed('q4-top-cell', (row) => topThree.some((top) => top.age === row.age && top.road === row.road))
      .classed('q4-cell-selected', (row) => rowKey(row) === selectedCellKey)
      .on('pointerenter focus', function(event, row) { d3.select(this).classed('q4-cell-hover', true); showTooltip(event, row); })
      .on('pointermove', showTooltip)
      .on('pointerleave blur', function() { d3.select(this).classed('q4-cell-hover', false); hideTooltip(); });
    enter.merge(cells).transition().duration(initial && !hasRendered ? motionDuration + 180 : motionDuration)
      .style('opacity', 1).attr('x', (row) => x(row.age)).attr('y', (row) => y(row.road))
      .attr('width', x.bandwidth()).attr('height', y.bandwidth()).attr('fill', (row) => fullScale(row.count));
    cells.exit().transition().duration(motionDuration).style('opacity', 0).remove();
    chart.selectAll('.q4-selected-outline').data(visibleRows.filter((row) => rowKey(row) === selectedCellKey), rowKey).join(
      (enter) => enter.append('rect').attr('class', 'q4-selected-outline').attr('pointer-events', 'none'),
      (update) => update,
      (exit) => exit.remove()
    ).attr('x', (row) => x(row.age)).attr('y', (row) => y(row.road))
      .attr('width', x.bandwidth()).attr('height', y.bandwidth()).attr('rx', 2);
    hasRendered = true;
    if (initial || announceState) {
      setStatus(`Showing ${visibleRows.length} observed combinations for ${ageFilter.selectedOptions[0]?.textContent.trim() || 'all age groups'} and ${roadFilter.selectedOptions[0]?.textContent.trim() || 'all road-user categories'}. The colour scale stays fixed to all valid data.`);
    }
  }

  function reset() {
    selectedCellKey = null;
    roadFilter.value = 'all';
    ageFilter.value = 'all';
    selectionInfo.hidden = true;
    selectionInfo.textContent = '';
    updateTopListSelection();
    hideTooltip();
    renderChart(false, true);
  }
  function scheduleResize() { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(() => renderChart()); }
  function initialize() {
    if (!window.d3) { setStatus('D3.js did not load. Refresh the page and try again.', true); return; }
    d3.csv(csvPath).then((rows) => {
      data = validate(rows);
      populateFilters();
      updateSummaries();
      roadFilter.addEventListener('change', () => { hideTooltip(); renderChart(false, true); });
      ageFilter.addEventListener('change', () => { hideTooltip(); renderChart(false, true); });
      resetButton.addEventListener('click', reset);
      renderChart(true);
    }).catch((error) => {
      console.error('Q4 visualisation could not be initialized:', error);
      setStatus(`Q4 data could not be loaded: ${error.message} Use a local web server to load the CSV.`, true);
    });
  }
  if (view && frame) {
    if ('ResizeObserver' in window) new ResizeObserver(scheduleResize).observe(frame);
    window.addEventListener('resize', scheduleResize, { passive: true });
    new MutationObserver(() => { if (!view.hidden) renderChart(true); }).observe(view, { attributes: true, attributeFilter: ['hidden'] });
    initialize();
  }
})();

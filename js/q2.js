(() => {
  'use strict';

  const view = document.querySelector('#view-q2');
  const frame = document.querySelector('#q2-chart-frame');
  const svg = d3.select('#q2-chart');
  const tooltip = document.querySelector('#q2-tooltip');
  const status = document.querySelector('#q2-status');
  const sortSelect = document.querySelector('#q2-sort');
  const genderDisplaySelect = document.querySelector('#q2-gender-display');
  const filterSelect = document.querySelector('#q2-filter');
  const resetButton = document.querySelector('#q2-reset');
  const numberFormat = d3.format(',d');
  const csvPath = 'data/Q2 Gender and road-user differences Bar Chart.csv';
  const colors = { male: '#315f4c', female: '#dc704b' };
  const motionDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 360;
  let data = [];
  let hasRendered = false;
  let resizeTimer;

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  function loadData() {
    return d3.csv(csvPath);
  }

  function validate(rows) {
    if (!rows.length) throw new Error('The Q2 CSV is empty.');
    const required = ['Road user', 'Female', 'Male'];
    required.forEach((column) => { if (!(column in rows[0])) throw new Error(`Missing required column “${column}”.`); });
    return rows.map((row, index) => {
      const category = row['Road user']?.trim();
      const femaleText = row.Female?.trim();
      const maleText = row.Male?.trim();
      const female = femaleText === '' ? NaN : Number(femaleText);
      const male = maleText === '' ? NaN : Number(maleText);
      const sourceRow = index + 2;
      if (!category) throw new Error(`Missing road-user category on CSV row ${sourceRow}.`);
      if (!Number.isFinite(female) || female < 0 || !Number.isFinite(male) || male < 0) throw new Error(`Invalid Female or Male value on CSV row ${sourceRow}.`);
      const difference = male - female;
      return { category, female, male, difference, absoluteDifference: Math.abs(difference), sourceIndex: index };
    });
  }

  function updateSummary() {
    const largest = d3.greatest(data, (row) => row.absoluteDifference);
    document.querySelector('#q2-total-male').textContent = numberFormat(d3.sum(data, (row) => row.male));
    document.querySelector('#q2-total-female').textContent = numberFormat(d3.sum(data, (row) => row.female));
    document.querySelector('#q2-largest-category').textContent = largest.category;
    document.querySelector('#q2-largest-detail').textContent = `${largest.difference >= 0 ? 'Male' : 'Female'} higher by ${numberFormat(largest.absoluteDifference)} hospitalisations`;
    const notable = [...data].sort((a, b) => b.absoluteDifference - a.absoluteDifference).slice(0, 3);
    const notableText = notable.slice(1).map((row) => `${row.category} (${row.difference >= 0 ? 'male' : 'female'} higher by ${numberFormat(row.absoluteDifference)})`).join(' and ');
    document.querySelector('#q2-insight').textContent = `The largest absolute difference is in ${largest.category}, where ${largest.difference >= 0 ? 'male' : 'female'} hospitalisations are higher by ${numberFormat(largest.absoluteDifference)}. Other notable differences include ${notableText || 'none beyond the largest category'}.`;
  }

  function sortedRows() {
    const rows = data.filter((row) => filterSelect.value === 'all' || (filterSelect.value === 'male-higher' && row.difference > 0) || (filterSelect.value === 'female-higher' && row.difference < 0));
    if (sortSelect.value === 'default') return rows;
    const sorters = { male: (a, b) => b.male - a.male, female: (a, b) => b.female - a.female };
    const selectedSorter = sorters[sortSelect.value];
    return rows.sort((a, b) => selectedSorter(a, b) || a.sourceIndex - b.sourceIndex);
  }

  function showTooltip(event) {
    const row = d3.select(event.currentTarget.parentNode).datum();
    const gender = event.currentTarget.dataset.gender;
    tooltip.innerHTML = `<strong>${row.category}</strong><span>${gender}: ${numberFormat(row[gender.toLowerCase()])}</span><small>Difference: ${numberFormat(row.absoluteDifference)} (${row.difference >= 0 ? 'male' : 'female'} higher)</small>`;
    tooltip.hidden = false;
    const frameRect = frame.getBoundingClientRect();
    const targetRect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX || targetRect.right) - frameRect.left;
    const y = (event.clientY || targetRect.top) - frameRect.top;
    const width = tooltip.offsetWidth || 230;
    tooltip.style.left = `${Math.max(8, Math.min(x + 12, frame.clientWidth - width - 8))}px`;
    tooltip.style.top = `${Math.max(8, y - tooltip.offsetHeight - 10)}px`;
  }

  function hideTooltip() { tooltip.hidden = true; }

  function renderChart(initial = false, announceState = false) {
    if (!data.length || !frame.clientWidth) return;
    const rows = sortedRows();
    const genders = genderDisplaySelect.value === 'both' ? ['Male', 'Female'] : [genderDisplaySelect.value === 'male' ? 'Male' : 'Female'];
    document.querySelectorAll('[data-q2-legend]').forEach((item) => {
      const visible = genders.includes(item.dataset.q2Legend);
      item.hidden = !visible;
      item.setAttribute('aria-hidden', String(!visible));
    });
    const genderLabel = genders.join(' and ');
    svg.attr('aria-label', 'Grouped bar chart of hospitalised road injury counts by road-user category and gender');
    const filterLabel = filterSelect.selectedOptions[0]?.textContent.trim() || 'All road-user groups';
    const sortLabel = sortSelect.selectedOptions[0]?.textContent.trim() || 'Default order';
    document.querySelector('#q2-svg-description').textContent = `Horizontal bars show recorded ${genderLabel.toLowerCase()} hospitalisation counts for ${rows.length} of ${data.length} road-user categories. Current category filter: ${filterLabel}. Current order: ${sortLabel}. Each keyboard-focusable bar announces its category, gender, exact count, and comparison difference. These are recorded counts, not population-adjusted rates.`;
    const width = frame.clientWidth;
    const narrow = width < 620;
    const margin = { top: 20, right: narrow ? 18 : 34, bottom: 46, left: narrow ? 158 : 218 };
    const rowHeight = narrow ? 48 : 42;
    const height = Math.max(330, rows.length * rowHeight + margin.top + margin.bottom);
    const plotWidth = Math.max(100, width - margin.left - margin.right);
    const plotHeight = Math.max(100, height - margin.top - margin.bottom);
    const maxValue = d3.max(data, (row) => d3.max(genders, (gender) => row[gender.toLowerCase()])) || 1;
    const x = d3.scaleLinear().domain([0, maxValue]).nice(5).range([0, plotWidth]);
    const y = d3.scaleBand().domain(rows.map((row) => row.category)).range([0, plotHeight]).paddingInner(.28).paddingOuter(.12);

    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);
    const chart = svg.selectAll('.q2-chart-inner').data([null]).join('g').attr('class', 'q2-chart-inner').attr('transform', `translate(${margin.left},${margin.top})`);
    chart.selectAll('.q2-grid').data([null]).join('g').attr('class', 'q2-grid').call(d3.axisBottom(x).ticks(5).tickSize(plotHeight).tickFormat('')).select('.domain').remove();
    chart.selectAll('.q2-x-axis').data([null]).join('g').attr('class', 'q2-x-axis').attr('transform', `translate(0,${plotHeight})`).call(d3.axisBottom(x).ticks(5).tickSizeOuter(0).tickFormat(numberFormat));
    chart.selectAll('.q2-x-label').data([null]).join('text').attr('class', 'q2-x-label').attr('x', plotWidth / 2).attr('y', plotHeight + 39).attr('text-anchor', 'middle').text('Hospitalisations (count)');
    chart.selectAll('.q2-y-label').data([null]).join('text').attr('class', 'q2-y-label').attr('transform', 'rotate(-90)').attr('x', -plotHeight / 2).attr('y', -(margin.left - 13)).attr('text-anchor', 'middle').text('Road-user group');
    chart.selectAll('.q2-y-axis').data([null]).join('g').attr('class', 'q2-y-axis').call(d3.axisLeft(y).tickSize(0)).selectAll('text').call((selection) => selection.each(function() { const text = d3.select(this); if (this.getComputedTextLength?.() > margin.left - 25) text.text(`${text.text().slice(0, 22)}…`); }));

    const groups = chart.selectAll('.q2-category').data(rows, (row) => row.category);
    const entered = groups.enter().append('g').attr('class', 'q2-category').attr('transform', (row) => `translate(0,${y(row.category)})`).style('opacity', 0);
    const merged = entered.merge(groups);
    merged.transition().duration(initial ? (motionDuration ? 650 : 0) : motionDuration).style('opacity', 1).attr('transform', (row) => `translate(0,${y(row.category)})`);
    merged.each(function(categoryRow) {
      const categoryGroup = d3.select(this);
      const bars = categoryGroup.selectAll('.q2-bar').data(genders, (gender) => gender);
      bars.exit().transition().duration(motionDuration).attr('width', 0).style('opacity', 0).remove();
      const barEnter = bars.enter().append('rect').attr('class', (gender) => `q2-bar q2-bar-${gender.toLowerCase()}`)
        .attr('data-gender', (gender) => gender).attr('x', 0).attr('width', 0).attr('rx', 2).style('opacity', 0);
      const visibleBars = barEnter.merge(bars);
      const paired = genders.length === 2;
      visibleBars.attr('tabindex', 0).attr('role', 'graphics-symbol').attr('fill', (gender) => colors[gender.toLowerCase()])
        .attr('aria-label', (gender) => `${categoryRow.category}, ${gender}: ${numberFormat(categoryRow[gender.toLowerCase()])} hospitalisations. Difference between genders: ${numberFormat(categoryRow.absoluteDifference)}, with ${categoryRow.difference >= 0 ? 'Male' : 'Female'} higher.`)
        .transition().duration(initial ? (motionDuration ? 650 : 0) : motionDuration)
        .style('opacity', 1)
        .attr('y', (gender) => paired ? (gender === 'Male' ? 2 : y.bandwidth() / 2 + 1) : 2)
        .attr('height', () => paired ? Math.max(7, y.bandwidth() / 2 - 3) : Math.max(7, y.bandwidth() - 4))
        .attr('width', (gender) => x(categoryRow[gender.toLowerCase()]));
    });
    groups.exit().transition().duration(motionDuration).style('opacity', 0).remove();
    merged.selectAll('.q2-bar').on('pointerenter focusin', function(event, row) { chart.classed('q2-has-highlight', true); merged.classed('q2-dimmed', (item) => item.category !== row.category); this.parentNode.classList.add('q2-selected'); showTooltip(event, row); }).on('pointermove', showTooltip).on('pointerleave focusout', function() { merged.classed('q2-dimmed', false); merged.classed('q2-selected', false); chart.classed('q2-has-highlight', false); hideTooltip(); });
    hasRendered = true;
    if (initial || announceState) setStatus(`Showing ${genders.join(' and ')} counts for ${rows.length} of ${data.length} road-user groups. ${filterLabel}. ${sortLabel}.`);
  }

  function reset() { sortSelect.value = 'default'; genderDisplaySelect.value = 'both'; filterSelect.value = 'all'; renderChart(false, true); }
  function initialize() {
    if (!window.d3) { setStatus('D3.js did not load. Refresh the page and try again.', true); return; }
    loadData().then((rows) => { data = validate(rows); updateSummary(); sortSelect.addEventListener('change', () => { hideTooltip(); renderChart(false, true); }); genderDisplaySelect.addEventListener('change', () => { hideTooltip(); renderChart(false, true); }); filterSelect.addEventListener('change', () => { hideTooltip(); renderChart(false, true); }); resetButton.addEventListener('click', reset); renderChart(!hasRendered); }).catch((error) => { console.error('Q2 visualisation could not be initialized:', error); setStatus(`Q2 data could not be loaded: ${error.message} Use a local web server to load the CSV.`, true); });
  }
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => renderChart(), 120); }, { passive: true });
  if (view && frame) { new MutationObserver(() => { if (!view.hidden) renderChart(!hasRendered); }).observe(view, { attributes: true, attributeFilter: ['hidden'] }); initialize(); }
})();

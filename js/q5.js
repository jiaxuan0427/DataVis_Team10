(() => {
  'use strict';

  const view = document.querySelector('#view-q5');
  const status = document.querySelector('#q5-status');
  const resetButton = document.querySelector('#q5-reset');
  const legend = d3.select('#q5-legend');
  const numberFormat = d3.format(',d');
  const percentFormat = d3.format('.1f');
  const csvPath = 'data/Q5 Remoteness distribution Donut Chart.csv';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const initialDuration = reducedMotion ? 0 : 720;
  const transitionDuration = reducedMotion ? 0 : 300;
  const remotenessPalette = {
    majorCities: '#315F4C',
    innerRegional: '#D8754F',
    outerRegional: '#5279A5',
    remote: '#B49A54',
    veryRemote: '#9876A8',
    other: '#929B9A'
  };
  const fallbackPalette = ['#5279A5', '#B49A54', '#9876A8', '#929B9A', '#D8754F', '#315F4C'];
  const unknownValues = new Set(['', 'unknown', 'missing', 'not stated', 'not applicable', 'n/a', 'na', 'null']);
  let data = [];
  let categories = [];
  let groups = {};
  let colors;
  let selectedCategory = null;
  let excludedRows = 0;
  let hideTimers = new WeakMap();

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  function identifyColumns(headers) {
    const statusColumn = headers.find((header) => /first.?nations.?status|indigenous.?status/i.test(header));
    const remotenessColumn = headers.find((header) => /remoteness/i.test(header));
    const countColumn = headers.find((header) => /hospitalisations?/i.test(header));
    if (!statusColumn || !remotenessColumn || !countColumn) {
      throw new Error(`Could not identify the Indigenous status, remoteness, and hospitalisation columns. CSV columns: ${headers.join(', ')}.`);
    }
    return { statusColumn, remotenessColumn, countColumn };
  }

  function populationGroup(value) {
    const normalized = value.trim().toLowerCase();
    if (normalized.includes('non-indigenous') || normalized.includes('non indigenous')) return 'nonIndigenous';
    if (normalized.includes('first nations') || normalized.includes('first nation')) return 'firstNations';
    return null;
  }

  function validate(rows) {
    if (!rows.length) throw new Error('The Q5 CSV is empty.');
    const columns = identifyColumns(rows.columns || Object.keys(rows[0]));
    const accepted = [];
    rows.forEach((row, index) => {
      const groupLabel = (row[columns.statusColumn] || '').trim();
      const category = (row[columns.remotenessColumn] || '').trim();
      const rawCount = (row[columns.countColumn] || '').trim();
      const group = populationGroup(groupLabel);
      const count = rawCount === '' ? NaN : Number(rawCount);
      if (!group || unknownValues.has(category.toLowerCase()) || !Number.isFinite(count) || count < 0) {
        excludedRows += 1;
        return;
      }
      accepted.push({ group, groupLabel, category, count, sourceRow: index + 2 });
    });
    if (!accepted.length) throw new Error('The CSV has no usable First Nations or Non-Indigenous records.');
    const keys = new Set();
    accepted.forEach((row) => {
      const key = `${row.group}\u0000${row.category}`;
      if (keys.has(key)) throw new Error(`Duplicate aggregated record for ${row.groupLabel}, ${row.category} (CSV row ${row.sourceRow}).`);
      keys.add(key);
    });
    const grouped = {
      firstNations: accepted.filter((row) => row.group === 'firstNations'),
      nonIndigenous: accepted.filter((row) => row.group === 'nonIndigenous')
    };
    if (!grouped.firstNations.length || !grouped.nonIndigenous.length) throw new Error('The CSV must contain records for both population groups.');
    return { accepted, grouped };
  }

  function percentageRows(rows) {
    const total = d3.sum(rows, (row) => row.count);
    return { total, rows: rows.map((row) => ({ ...row, total, percentage: total ? row.count / total * 100 : 0 })) };
  }

  function colorForCategory(category, usedColors) {
    const normalized = category.trim().toLowerCase();
    let preferred;
    if (/major cit(y|ies)/.test(normalized)) preferred = remotenessPalette.majorCities;
    else if (/inner regional/.test(normalized)) preferred = remotenessPalette.innerRegional;
    else if (/outer regional/.test(normalized)) preferred = remotenessPalette.outerRegional;
    else if (/very remote/.test(normalized)) preferred = remotenessPalette.veryRemote;
    else if (/^remote$/.test(normalized)) preferred = remotenessPalette.remote;
    else if (/other|unknown/.test(normalized)) preferred = remotenessPalette.other;
    else if (/regional/.test(normalized)) preferred = remotenessPalette.innerRegional;
    if (preferred && !usedColors.has(preferred)) { usedColors.add(preferred); return preferred; }
    const fallback = fallbackPalette.find((color) => !usedColors.has(color));
    if (fallback) { usedColors.add(fallback); return fallback; }
    return d3.interpolateSinebow((usedColors.size * 0.61803398875) % 1);
  }

  function categoryInsights(first, non) {
    const firstLargest = d3.greatest(first.rows, (row) => row.percentage);
    const nonLargest = d3.greatest(non.rows, (row) => row.percentage);
    const differences = categories.map((category) => {
      const firstRow = first.rows.find((row) => row.category === category);
      const nonRow = non.rows.find((row) => row.category === category);
      if (!firstRow || !nonRow) return null;
      return { category, firstPercentage: firstRow.percentage, nonPercentage: nonRow.percentage };
    }).filter(Boolean).sort((a, b) => Math.abs(b.firstPercentage - b.nonPercentage) - Math.abs(a.firstPercentage - a.nonPercentage));
    if (!differences.length) throw new Error('No remoteness category is recorded for both population groups, so their distributions cannot be directly compared.');
    const largestGap = differences[0];
    const direction = largestGap.firstPercentage >= largestGap.nonPercentage ? 'First Nations people' : 'Non-Indigenous Australians';
    const insights = [
      `The largest share for First Nations people is ${firstLargest.category} (${percentFormat(firstLargest.percentage)}% of their recorded hospitalisations).`,
      `The largest share for Non-Indigenous Australians is ${nonLargest.category} (${percentFormat(nonLargest.percentage)}% of their recorded hospitalisations).`,
      `The largest distribution difference is in ${largestGap.category}: ${percentFormat(largestGap.firstPercentage)}% for First Nations people and ${percentFormat(largestGap.nonPercentage)}% for Non-Indigenous Australians, a ${percentFormat(Math.abs(largestGap.firstPercentage - largestGap.nonPercentage))} percentage-point gap toward ${direction}.`
    ];
    d3.select('#q5-insights').selectAll('li').data(insights).join('li').text((text) => text);
  }

  function renderLegend() {
    legend.selectAll('button').data(categories, (category) => category).join('button')
      .attr('type', 'button').attr('class', 'q5-legend-item').attr('aria-pressed', 'false')
      .each(function(category) {
        const item = d3.select(this);
        item.selectAll('.q5-legend-swatch').data([category]).join('span').attr('class', 'q5-legend-swatch')
          .attr('aria-hidden', 'true').style('background-color', colors(category));
        item.selectAll('.q5-legend-label').data([category]).join('span').attr('class', 'q5-legend-label').text(category);
      })
      .on('click', (event, category) => toggleSelection(category));
  }

  function makeTooltip(frame, tooltip, row, groupLabel, event, target) {
    const selection = d3.select(tooltip);
    const lines = [
      { tag: 'strong', text: groupLabel },
      { tag: 'span', text: row.category },
      { tag: 'span', text: `${numberFormat(row.count)} hospitalisations` },
      { tag: 'small', text: `${percentFormat(row.percentage)}% of this group` }
    ];
    selection.selectAll('.q5-tooltip-line').data(lines).join((enter) => enter.append((line) => document.createElement(line.tag)))
      .attr('class', 'q5-tooltip-line').text((line) => line.text);
    clearTimeout(hideTimers.get(tooltip));
    tooltip.hidden = false;
    requestAnimationFrame(() => tooltip.classList.add('is-visible'));
    const frameRect = frame.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const x = event?.clientX ? event.clientX - frameRect.left : targetRect.left + targetRect.width / 2 - frameRect.left;
    const y = event?.clientY ? event.clientY - frameRect.top : targetRect.top - frameRect.top;
    tooltip.style.left = `${Math.max(7, Math.min(x + 10, frame.clientWidth - tooltip.offsetWidth - 7))}px`;
    tooltip.style.top = `${Math.max(7, y - tooltip.offsetHeight - 9)}px`;
  }

  function hideTooltip(tooltip) {
    tooltip.classList.remove('is-visible');
    clearTimeout(hideTimers.get(tooltip));
    hideTimers.set(tooltip, setTimeout(() => { tooltip.hidden = true; }, reducedMotion ? 0 : 160));
  }

  function updateChartDescriptions() {
    [
      { id: '#q5-first-chart-desc', rows: groups.firstNations || [], label: 'First Nations people' },
      { id: '#q5-non-chart-desc', rows: groups.nonIndigenous || [], label: 'Non-Indigenous Australians' }
    ].forEach(({ id, rows, label }) => {
      if (!rows.length) return;
      const total = d3.sum(rows, (row) => row.count);
      const largest = d3.greatest(rows, (row) => row.count);
      const largestShare = total ? largest.count / total * 100 : 0;
      const selected = selectedCategory ? rows.find((row) => row.category === selectedCategory) : null;
      const selectionDescription = selected
        ? ` ${selectedCategory} is selected; its segment is highlighted.`
        : selectedCategory
          ? ` ${selectedCategory} is selected in the other chart; no matching segment is present here.`
          : ' No remoteness category is selected.';
      document.querySelector(id).textContent = `This donut shows how ${numberFormat(total)} recorded hospitalisations for ${label} are distributed across ${rows.length} remoteness categories. The largest category is ${largest.category}, with ${percentFormat(largestShare)} percent of this group’s total. Focus a segment to hear its count and percentage; use Enter or Space to select it.${selectionDescription} Counts describe recorded hospitalisations, not population-adjusted rates or individual injury risk.`;
    });
  }

  function updateSelection() {
    d3.selectAll('.q5-segment')
      .classed('q5-selected', (arc) => selectedCategory === arc.data.category)
      .classed('q5-dimmed', (arc) => selectedCategory !== null && selectedCategory !== arc.data.category)
      .attr('aria-pressed', (arc) => String(arc.data.category === selectedCategory));
    d3.select('#q5-legend').selectAll('.q5-legend-item')
      .classed('q5-legend-selected', (category) => category === selectedCategory)
      .attr('aria-pressed', (category) => String(category === selectedCategory));
    updateChartDescriptions();
  }

  function toggleSelection(category) {
    selectedCategory = selectedCategory === category ? null : category;
    updateSelection();
  }

  function renderDonut(config, population, groupLabel) {
    const { total, rows } = population;
    const width = 320;
    const height = 290;
    const centerX = width / 2;
    const centerY = 132;
    const outerRadius = 101;
    const innerRadius = 61;
    const svg = d3.select(config.svg).attr('viewBox', `0 0 ${width} ${height}`).attr('role', 'group');
    const root = svg.selectAll('.q5-donut-root').data([null]).join('g').attr('class', 'q5-donut-root').attr('transform', `translate(${centerX},${centerY})`);
    const pie = d3.pie().sort(null).value((row) => row.count).padAngle(0.012);
    const arc = d3.arc().innerRadius(innerRadius).outerRadius(outerRadius);
    const expandedArc = d3.arc().innerRadius(innerRadius).outerRadius(outerRadius + 7);
    const arcs = pie(rows);
    const segments = root.selectAll('.q5-segment').data(arcs, (datum) => datum.data.category);
    const enter = segments.enter().append('path').attr('class', 'q5-segment').attr('tabindex', 0).attr('role', 'button')
      .attr('aria-label', (datum) => `${groupLabel}, ${datum.data.category}: ${numberFormat(datum.data.count)} hospitalisations, ${percentFormat(datum.data.percentage)} percent`)
      .attr('fill', (datum) => colors(datum.data.category)).attr('d', arc);
    enter.each(function(datum) { this._current = { ...datum, endAngle: datum.startAngle }; });
    const merged = enter.merge(segments).attr('aria-pressed', (datum) => String(datum.data.category === selectedCategory));
    merged.on('pointerenter focus', function(event, datum) {
      d3.select(this).raise().transition().duration(transitionDuration).attr('d', expandedArc);
      makeTooltip(config.frame, config.tooltip, datum.data, groupLabel, event, this);
    }).on('pointermove', function(event, datum) {
      makeTooltip(config.frame, config.tooltip, datum.data, groupLabel, event, this);
    }).on('pointerleave blur', function() {
      d3.select(this).transition().duration(transitionDuration).attr('d', arc);
      hideTooltip(config.tooltip);
    }).on('click', (event, datum) => toggleSelection(datum.data.category))
      .on('keydown', (event, datum) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleSelection(datum.data.category); }
      });
    merged.transition().duration(segments.size() ? transitionDuration : initialDuration)
      .attrTween('d', function(datum) {
        const interpolate = d3.interpolate(this._current || { ...datum, endAngle: datum.startAngle }, datum);
        this._current = interpolate(1);
        return (t) => arc(interpolate(t));
      });
    segments.exit().remove();
    root.selectAll('.q5-center-total').data([total]).join('text').attr('class', 'q5-center-total')
      .attr('text-anchor', 'middle').attr('y', -2).text(numberFormat);
    root.selectAll('.q5-center-label').data([null]).join('text').attr('class', 'q5-center-label')
      .attr('text-anchor', 'middle').attr('y', 19).text('hospitalisations');
    updateSelection();
  }

  function render() {
    const first = percentageRows(groups.firstNations);
    const non = percentageRows(groups.nonIndigenous);
    renderDonut({ svg: '#q5-first-chart', frame: document.querySelector('#q5-first-frame'), tooltip: document.querySelector('#q5-first-tooltip') }, first, 'First Nations people');
    renderDonut({ svg: '#q5-non-chart', frame: document.querySelector('#q5-non-frame'), tooltip: document.querySelector('#q5-non-tooltip') }, non, 'Non-Indigenous Australians');
    renderLegend();
    categoryInsights(first, non);
    document.querySelector('#q5-data-note-copy').textContent = excludedRows
      ? `Excluded ${excludedRows} row${excludedRows === 1 ? '' : 's'} with missing, unknown, invalid or out-of-scope values. The CSV counts were already aggregated by population group and remoteness category, so they were used as provided.`
      : 'No rows were excluded. The CSV counts were already aggregated by population group and remoteness category, so they were used as provided.';
    setStatus(`Loaded ${numberFormat(first.total)} First Nations and ${numberFormat(non.total)} Non-Indigenous hospitalisations across ${categories.length} remoteness categories.`);
  }

  function initialize() {
    if (!window.d3) { setStatus('D3.js did not load. Refresh the page and try again.', true); return; }
    d3.csv(csvPath).then((rows) => {
      const parsed = validate(rows);
      data = parsed.accepted;
      groups = parsed.grouped;
      categories = [...new Set(data.map((row) => row.category))];
      const usedColors = new Set();
      colors = d3.scaleOrdinal().domain(categories).range(categories.map((category) => colorForCategory(category, usedColors)));
      render();
      resetButton.addEventListener('click', () => {
        selectedCategory = null;
        updateSelection();
        d3.selectAll('.q5-tooltip').each(function() { hideTooltip(this); });
      });
    }).catch((error) => {
      console.error('Q5 visualisation could not be initialized:', error);
      setStatus(`Q5 data could not be loaded: ${error.message} Use a local web server to load the CSV.`, true);
    });
  }

  if (view) initialize();
})();

(() => {
  'use strict';

  if (!window.d3) {
    const loadStatus = document.querySelector('#q1-status');
    if (loadStatus) {
      loadStatus.textContent = 'D3.js did not load. Check your internet connection and refresh the page.';
      loadStatus.classList.add('is-error');
    }
    return;
  }

  const csvPath = 'data/Q1_National_Annual_Injuries.csv';
  const expectedYears = Array.from({ length: 11 }, (_, index) => 2011 + index);
  const annotationYears = [2019, 2020, 2021];

  const view = document.querySelector('#view-q1');
  const frame = document.querySelector('#q1-chart-frame');
  const svg = d3.select('#q1-chart');
  const tooltip = document.querySelector('#q1-tooltip');
  const status = document.querySelector('#q1-status');
  const periodSelect = document.querySelector('#q1-period');
  const rangeControls = document.querySelector('#q1-range-controls');
  const startSelect = document.querySelector('#q1-start');
  const endSelect = document.querySelector('#q1-end');
  const annotationsToggle = document.querySelector('#q1-show-annotations');
  const resetButton = document.querySelector('#q1-reset');
  let data = [];
  let resizeObserver;
  let resizeFrame = 0;
  let tooltipPinned = false;

  const numberFormat = d3.format(',d');
  const averageFormat = d3.format(',.2f');
  const percentFormat = d3.format('+.2f');

  function setStatus(message, isError = false) {
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  function loadQ1Data() {
    return d3.csv(csvPath, (row, index) => {
      const yearText = row['Calendar year']?.trim();
      const countText = row.Total_Hospitalisations?.trim();
      return {
        year: yearText === '' ? NaN : Number(yearText),
        count: countText === '' ? NaN : Number(countText),
        sourceRow: index + 2,
      };
    });
  }

  function validateQ1Data(rows) {
    if (!rows.length) throw new Error('The Q1 CSV is empty.');

    const seenYears = new Set();
    rows.forEach((row) => {
      if (!Number.isInteger(row.year)) throw new Error(`Invalid calendar year on CSV row ${row.sourceRow}.`);
      if (seenYears.has(row.year)) throw new Error(`Duplicate calendar year: ${row.year}.`);
      if (!Number.isFinite(row.count) || row.count <= 0) throw new Error(`Invalid hospitalisation count for ${row.year}.`);
      seenYears.add(row.year);
    });

    const missingYears = expectedYears.filter((year) => !seenYears.has(year));
    const unexpectedYears = [...seenYears].filter((year) => !expectedYears.includes(year));
    if (rows.length !== expectedYears.length || missingYears.length || unexpectedYears.length) {
      throw new Error(`Expected exactly one record for each year 2011–2021. Missing: ${missingYears.join(', ') || 'none'}; unexpected: ${unexpectedYears.join(', ') || 'none'}.`);
    }

    return [...rows].sort((a, b) => a.year - b.year);
  }

  function calculateStatistics(rows) {
    if (!rows.length) return null;
    const total = d3.sum(rows, (row) => row.count);
    const highest = d3.greatest(rows, (row) => row.count);
    const lowest = d3.least(rows, (row) => row.count);
    return { total, average: total / rows.length, highest, lowest, years: rows.length };
  }

  function filterByYearRange(rows, startYear, endYear) {
    return rows.filter((row) => row.year >= startYear && row.year <= endYear);
  }

  function calculatePeriodComparison(rows) {
    const earlier = filterByYearRange(rows, 2011, 2019);
    const recent = filterByYearRange(rows, 2020, 2021);
    const earlierStats = calculateStatistics(earlier);
    const recentStats = calculateStatistics(recent);
    return {
      earlier: earlierStats,
      recent: recentStats,
      difference: ((recentStats.average - earlierStats.average) / earlierStats.average) * 100,
    };
  }

  function selectedRange() {
    switch (periodSelect.value) {
      case 'earlier': return [2011, 2019];
      case 'recent': return [2020, 2021];
      case 'custom': return [Number(startSelect.value), Number(endSelect.value)];
      default: return [2011, 2021];
    }
  }

  function renderStatisticsCards(rows) {
    const stats = calculateStatistics(rows);
    if (!stats) return;

    document.querySelector('#q1-total').textContent = numberFormat(stats.total);
    document.querySelector('#q1-average').textContent = averageFormat(stats.average);
    document.querySelector('#q1-highest').textContent = numberFormat(stats.highest.count);
    document.querySelector('#q1-highest-detail').textContent = `${stats.highest.year} · highest in selection`;
    document.querySelector('#q1-lowest').textContent = numberFormat(stats.lowest.count);
    document.querySelector('#q1-lowest-detail').textContent = `${stats.lowest.year} · lowest in selection`;
  }

  function renderPeriodComparison(rows) {
    const comparison = calculatePeriodComparison(rows);
    document.querySelector('#q1-period-a-total').textContent = numberFormat(comparison.earlier.total);
    document.querySelector('#q1-period-a-average').textContent = averageFormat(comparison.earlier.average);
    document.querySelector('#q1-period-b-total').textContent = numberFormat(comparison.recent.total);
    document.querySelector('#q1-period-b-average').textContent = averageFormat(comparison.recent.average);
    document.querySelector('#q1-period-difference').textContent = `${percentFormat(comparison.difference)}%`;
  }

  function renderAnnotationCopy(rows) {
    const byYear = new Map(rows.map((row) => [row.year, row]));
    const year2019 = byYear.get(2019);
    const year2020 = byYear.get(2020);
    const year2021 = byYear.get(2021);
    const change2020 = ((year2020.count - year2019.count) / year2019.count) * 100;
    const change2021 = ((year2021.count - year2020.count) / year2020.count) * 100;
    const below2019 = year2019.count - year2021.count;

    document.querySelector('#q1-annotation-2019').textContent = `${numberFormat(year2019.count)} hospitalisations, the highest annual count.`;
    document.querySelector('#q1-annotation-2020').textContent = `${numberFormat(Math.abs(year2020.count - year2019.count))} fewer than 2019 (${percentFormat(change2020)}%).`;
    document.querySelector('#q1-annotation-2021').textContent = `${numberFormat(year2021.count - year2020.count)} more than 2020 (${percentFormat(change2021)}%); ${numberFormat(below2019)} below 2019.`;

    const firstCount = document.querySelector('[data-q1-first-count]');
    if (firstCount) firstCount.textContent = numberFormat(byYear.get(2011).count);

    const fullStats = calculateStatistics(rows);
    document.querySelector('#q1-insight').textContent = `Counts rose from ${numberFormat(rows[0].count)} in 2011 to a high of ${numberFormat(fullStats.highest.count)} in ${fullStats.highest.year}. After a lower count in 2020, the total rose in 2021, remaining ${numberFormat(below2019)} below the 2019 high.`;
  }

  function showTooltip(event, row, byYear, pin = false) {
    const previous = byYear.get(row.year - 1);
    const yearChange = previous ? row.count - previous.count : null;
    const percentageChange = previous ? (yearChange / previous.count) * 100 : null;
    const changeText = previous
      ? `${yearChange > 0 ? '+' : yearChange < 0 ? '−' : ''}${numberFormat(Math.abs(yearChange))} (${percentFormat(percentageChange)}%)`
      : 'Unavailable for first year';

    tooltip.innerHTML = `<strong>${row.year}</strong><span>${numberFormat(row.count)} hospitalisations</span><small>Change from previous year: ${changeText}</small>`;
    tooltip.dataset.year = String(row.year);
    if (pin) tooltipPinned = true;
    tooltip.hidden = false;

    const frameRect = frame.getBoundingClientRect();
    const targetRect = event.currentTarget.getBoundingClientRect();
    const pointX = Number.isFinite(event.clientX) && event.clientX > 0
      ? event.clientX - frameRect.left
      : targetRect.left + targetRect.width / 2 - frameRect.left;
    const pointY = Number.isFinite(event.clientY) && event.clientY > 0
      ? event.clientY - frameRect.top
      : targetRect.top - frameRect.top;
    const tooltipWidth = tooltip.offsetWidth || 230;
    const left = Math.max(8, Math.min(pointX + 12, frame.clientWidth - tooltipWidth - 8));
    const top = Math.max(8, Math.min(pointY - 20, frame.clientHeight - tooltip.offsetHeight - 8));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function describeDataPoint(row, byYear, markType) {
    const previous = byYear.get(row.year - 1);
    if (!previous) return `${markType} for ${row.year}: ${numberFormat(row.count)} hospitalisations. Change from previous year unavailable. Press Enter or Space to pin or dismiss the tooltip.`;
    const change = row.count - previous.count;
    const changeText = `${change > 0 ? '+' : change < 0 ? 'minus ' : ''}${numberFormat(Math.abs(change))} (${percentFormat((change / previous.count) * 100)}%)`;
    return `${markType} for ${row.year}: ${numberFormat(row.count)} hospitalisations. Change from previous year: ${changeText}. Press Enter or Space to pin or dismiss the tooltip.`;
  }

  function hideTooltip() {
    if (tooltipPinned) return;
    tooltip.hidden = true;
  }

  function renderTooltips(selection, byYear) {
    selection
      .on('pointerenter focus', (event, row) => showTooltip(event, row, byYear))
      .on('pointermove', (event, row) => { if (!tooltipPinned) showTooltip(event, row, byYear); })
      .on('pointerleave blur', hideTooltip)
      .on('keydown', (event, row) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (tooltipPinned && tooltip.dataset.year === String(row.year)) {
          tooltipPinned = false;
          tooltip.hidden = true;
        } else showTooltip(event, row, byYear, true);
      })
      .on('click', (event, row) => {
        if (tooltipPinned && tooltip.dataset.year === String(row.year)) {
          tooltipPinned = false;
          tooltip.hidden = true;
        } else showTooltip(event, row, byYear, true);
      });
  }

  function renderAnnotations(plot, rows, x, y, plotWidth, plotHeight) {
    const enabled = annotationsToggle.checked;
    const selectedAnnotations = rows.filter((row) => annotationYears.includes(row.year));
    const annotationLayer = plot.append('g')
      .attr('class', 'q1-annotation-layer')
      .attr('aria-hidden', 'true')
      .style('display', enabled ? null : 'none');

    const annotations = annotationLayer.selectAll('.q1-annotation-marker')
      .data(selectedAnnotations, (row) => row.year)
      .join('g')
      .attr('class', (row) => `q1-annotation-marker q1-annotation-${row.year}`)
      .attr('transform', (row) => `translate(${x(row.year) + x.bandwidth() / 2},0)`);

    annotations.append('line')
      .attr('x1', 0).attr('x2', 0)
      .attr('y1', 25)
      .attr('y2', (row) => Math.max(34, y(row.count) - 12))
      .attr('class', 'q1-annotation-stem');
    annotations.append('circle').attr('cy', 13).attr('r', 9).attr('class', 'q1-annotation-badge');
    annotations.append('text').attr('y', 16).attr('text-anchor', 'middle').text((row) => annotationYears.indexOf(row.year) + 1);

    plot.selectAll('.q1-annotation-marker line').attr('x2', 0);
    plot.selectAll('.q1-annotation-marker').attr('data-plot-width', plotWidth).attr('data-plot-height', plotHeight);
  }

  function renderCombinationChart(rows) {
    const width = frame.clientWidth;
    if (!width || !rows.length) return;

    const isNarrow = width < 540;
    const margin = { top: 62, right: isNarrow ? 13 : 28, bottom: isNarrow ? 76 : 58, left: isNarrow ? 57 : 70 };
    const height = isNarrow ? 360 : Math.max(410, Math.min(520, width * 0.53));
    const plotWidth = Math.max(100, width - margin.left - margin.right);
    const plotHeight = height - margin.top - margin.bottom;
    const byYear = new Map(data.map((row) => [row.year, row]));

    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', width)
      .attr('height', height)
      .attr('preserveAspectRatio', 'xMidYMin meet');
    const rangeStats = calculateStatistics(rows);
    svg.append('desc').attr('id', 'q1-svg-description').text(`Combined bar and line chart of recorded non-fatal hospitalisations from ${rows[0].year} to ${rows[rows.length - 1].year}. Each bar and point represents one calendar year. The highest count in this selection is ${rangeStats.highest.year}, with ${numberFormat(rangeStats.highest.count)} hospitalisations; the lowest is ${rangeStats.lowest.year}, with ${numberFormat(rangeStats.lowest.count)}. Focus a bar or point to hear its count and year-on-year change. Counts are not population-adjusted rates.`);

    const x = d3.scaleBand().domain(rows.map((row) => row.year)).range([0, plotWidth]).paddingInner(0.24).paddingOuter(0.1);
    const upperBound = d3.max(rows, (row) => row.count) || 1;
    const y = d3.scaleLinear().domain([0, upperBound * 1.12]).nice(5).range([plotHeight, 0]);

    const chart = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
    const grid = chart.append('g').attr('class', 'q1-grid')
      .call(d3.axisLeft(y).ticks(5).tickSize(-plotWidth).tickFormat(''));
    grid.select('.domain').remove();

    chart.append('g').attr('class', 'q1-y-axis')
      .call(d3.axisLeft(y).ticks(5).tickFormat(d3.format(',')));
    chart.append('text').attr('class', 'q1-y-label')
      .attr('transform', 'rotate(-90)').attr('x', -plotHeight / 2).attr('y', -49)
      .attr('text-anchor', 'middle').text('Hospitalisations');

    const xAxis = chart.append('g').attr('class', 'q1-x-axis')
      .attr('transform', `translate(0,${plotHeight})`)
      .call(d3.axisBottom(x).tickSizeOuter(0).tickFormat((year) => String(year)));
    if (isNarrow) {
      xAxis.selectAll('text').attr('text-anchor', 'end').attr('dx', '-0.55em').attr('dy', '0.15em').attr('transform', 'rotate(-42)');
    }
    chart.append('text').attr('class', 'q1-x-label').attr('x', plotWidth / 2).attr('y', plotHeight + (isNarrow ? 65 : 45))
      .attr('text-anchor', 'middle').text('Calendar year');

    const barColor = (row) => row.year === 2019 ? '#dc704b' : row.year === 2020 ? '#c28a71' : row.year === 2021 ? '#315f4c' : '#a9bfaa';
    const bars = chart.selectAll('.q1-bar').data(rows, (row) => row.year).join('rect')
      .attr('class', 'q1-bar')
      .attr('x', (row) => x(row.year))
      .attr('y', (row) => y(row.count))
      .attr('width', x.bandwidth())
      .attr('height', (row) => y(0) - y(row.count))
      .attr('rx', 2)
      .attr('fill', barColor)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-controls', 'q1-tooltip')
      .attr('aria-label', (row) => describeDataPoint(row, byYear, 'Bar'));

    const line = d3.line().x((row) => x(row.year) + x.bandwidth() / 2).y((row) => y(row.count));
    chart.append('path').datum(rows).attr('class', 'q1-trend-line').attr('d', line);

    const markers = chart.selectAll('.q1-point').data(rows, (row) => row.year).join('circle')
      .attr('class', 'q1-point')
      .attr('cx', (row) => x(row.year) + x.bandwidth() / 2)
      .attr('cy', (row) => y(row.count))
      .attr('r', (row) => annotationYears.includes(row.year) ? 5 : 3.5)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-controls', 'q1-tooltip')
      .attr('aria-label', (row) => describeDataPoint(row, byYear, 'Point'));

    renderAnnotations(chart, rows, x, y, plotWidth, plotHeight);
    renderTooltips(bars, byYear);
    renderTooltips(markers, byYear);
  }

  function renderCurrentRange() {
    if (!data.length) return;
    tooltipPinned = false;
    tooltip.hidden = true;
    const [startYear, endYear] = selectedRange();
    const visibleRows = filterByYearRange(data, startYear, endYear);
    renderStatisticsCards(visibleRows);
    if (frame.clientWidth > 0) renderCombinationChart(visibleRows);
    const periodLabel = periodSelect.options[periodSelect.selectedIndex].text;
    setStatus(`Showing ${visibleRows.length} ${visibleRows.length === 1 ? 'year' : 'years'}: ${startYear}–${endYear} (${periodLabel}).`);
  }

  function populateYearSelects(rows) {
    const options = rows.map((row) => new Option(String(row.year), String(row.year)));
    startSelect.replaceChildren(...options.map((option) => option.cloneNode(true)));
    endSelect.replaceChildren(...options.map((option) => option.cloneNode(true)));
    startSelect.value = '2011';
    endSelect.value = '2021';
  }

  function enforceYearOrder(changedControl) {
    if (Number(startSelect.value) > Number(endSelect.value)) {
      if (changedControl === startSelect) endSelect.value = startSelect.value;
      else startSelect.value = endSelect.value;
    }
    renderCurrentRange();
  }

  function resetFilters() {
    periodSelect.value = 'all';
    startSelect.value = '2011';
    endSelect.value = '2021';
    rangeControls.disabled = true;
    annotationsToggle.checked = true;
    document.querySelector('#q1-annotation-list').hidden = false;
    renderCurrentRange();
  }

  function scheduleChartResize() {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (data.length && frame.clientWidth > 0) renderCurrentRange();
    });
  }

  function bindControls() {
    document.addEventListener('pointerdown', (event) => {
      if (event.target.closest('.q1-chart-frame')) return;
      tooltipPinned = false;
      tooltip.hidden = true;
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      tooltipPinned = false;
      tooltip.hidden = true;
    });
    periodSelect.addEventListener('change', () => {
      rangeControls.disabled = periodSelect.value !== 'custom';
      renderCurrentRange();
    });
    startSelect.addEventListener('change', () => enforceYearOrder(startSelect));
    endSelect.addEventListener('change', () => enforceYearOrder(endSelect));
    annotationsToggle.addEventListener('change', () => {
      document.querySelector('#q1-annotation-list').hidden = !annotationsToggle.checked;
      renderCurrentRange();
    });
    resetButton.addEventListener('click', resetFilters);

    if ('ResizeObserver' in window) {
      resizeObserver = new ResizeObserver(scheduleChartResize);
      resizeObserver.observe(frame);
    }
    window.addEventListener('resize', scheduleChartResize, { passive: true });
    if (view && 'MutationObserver' in window) {
      const viewObserver = new MutationObserver(scheduleChartResize);
      viewObserver.observe(view, { attributes: true, attributeFilter: ['hidden'] });
    }
  }

  async function initializeQ1() {
    if (!window.d3) {
      setStatus('D3.js did not load. Check your internet connection and refresh the page.', true);
      return;
    }
    try {
      const rows = await loadQ1Data();
      data = validateQ1Data(rows);
      populateYearSelects(data);
      renderPeriodComparison(data);
      renderAnnotationCopy(data);
      bindControls();
      renderCurrentRange();
    } catch (error) {
      console.error('Q1 visualisation could not be initialized:', error);
      setStatus(`Q1 data could not be loaded: ${error.message} Use a local web server to load the CSV.`, true);
    }
  }

  if (window.d3 && view && frame) initializeQ1();
  else if (!window.d3) setStatus('D3.js did not load. Check your internet connection and refresh the page.', true);
})();

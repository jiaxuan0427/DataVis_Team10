(() => {
  const root = document.querySelector('#view-q3');
  if (!root || !window.d3) return;

  const years = d3.range(2011, 2022);
  const csvUrl = 'data/Q3_State_Territory_Hospitalisations.csv';
  const boundaryUrl = 'https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/STE/MapServer/1/query?where=1%3D1&outFields=state_code_2021%2Cstate_name_2021&outSR=4326&returnGeometry=true&f=geojson';
  const jurisdictions = [
    { key: 'Australian Capital Territory', short: 'ACT', map: 'ACT' },
    { key: 'New South Wales', short: 'NSW', map: 'NSW' },
    { key: 'Northern Territory', short: 'NT', map: 'NT' },
    { key: 'Queensland', short: 'QLD', map: 'QLD' },
    { key: 'South Australia', short: 'SA', map: 'SA' },
    { key: 'Tasmania', short: 'TAS', map: 'TAS' },
    { key: 'Victoria', short: 'VIC', map: 'VIC' },
    { key: 'Western Australia', short: 'WA', map: 'WA' },
  ];
  const byName = new Map(jurisdictions.map((d) => [d.key, d]));
  const number = d3.format(',');
  const controls = {
    year: root.querySelector('#q3-year'),
    yearLabel: root.querySelector('#q3-year-label'),
    mapYear: root.querySelector('#q3-map-year'),
    state: root.querySelector('#q3-state'),
    selectedName: root.querySelector('#q3-selected-name'),
    selectedCount: root.querySelector('#q3-selected-count'),
    ranking: root.querySelector('#q3-ranking'),
    rankingYear: root.querySelector('#q3-ranking-year'),
    rankingOrder: root.querySelector('#q3-rank-order'),
    insights: root.querySelector('#q3-insights'),
    mapDescription: root.querySelector('#q3-map-desc'),
    trendDescription: root.querySelector('#q3-trend-desc'),
    selectionAnnouncement: root.querySelector('#q3-selection-announcement'),
    status: root.querySelector('#q3-status'),
    previous: root.querySelector('#q3-previous'),
    next: root.querySelector('#q3-next'),
    speed: root.querySelector('#q3-speed'),
    play: root.querySelector('#q3-play'),
    pause: root.querySelector('#q3-pause'),
    reset: root.querySelector('#q3-reset'),
    playStatus: root.querySelector('#q3-play-status'),
    tooltip: root.querySelector('#q3-tooltip'),
    mapFrame: root.querySelector('#q3-map-frame'),
  };
  const mapSvg = d3.select('#q3-map');
  const trendSvg = d3.select('#q3-trend');
  const mapWidth = 720;
  const mapHeight = 465;
  mapSvg.attr('viewBox', `0 0 ${mapWidth} ${mapHeight}`).attr('preserveAspectRatio', 'xMidYMid meet');
  const mapLayer = mapSvg.append('g').attr('class', 'q3-map-layer');
  const trendWidth = 390;
  const trendHeight = 165;
  const trendMargin = { top: 10, right: 9, bottom: 25, left: 39 };
  trendSvg.attr('viewBox', `0 0 ${trendWidth} ${trendHeight}`).attr('preserveAspectRatio', 'xMidYMid meet');
  let rows = [];
  let features = [];
  let mapFeatures = [];
  let selected = 'Australia';
  let currentYear = 2011;
  let timer = null;
  let mapProjection;
  let mapPath;
  let mapPaths = d3.select(null);
  let trendPoints = d3.select(null);
  let rankingRows = d3.select(null);
  let yearRows = new Map();
  let yearRecordsByYear = new Map();
  let stateRows = new Map();
  let tooltipState = null;
  let tooltipContent = '';
  let tooltipBounds = null;
  let tooltipSize = { width: 0, height: 0 };
  let tooltipPointer = null;
  let tooltipFrame = 0;

  function setStatus(message, error = false) {
    controls.status.textContent = message;
    controls.status.classList.toggle('is-error', error);
  }

  function mapRecord(record) {
    const name = byName.get(record.State_Name?.trim());
    const year = Number(record['Calendar year']);
    const count = Number(record.Hospitalisations);
    if (!name || !years.includes(year) || !Number.isFinite(count)) return null;
    return { ...name, year, count };
  }

  function validateData(data, geojson) {
    const parsed = data.map(mapRecord);
    if (parsed.some((d) => !d)) throw new Error('The CSV contains an unrecognized state, year, or count.');
    const expected = years.length * jurisdictions.length;
    if (parsed.length !== expected) throw new Error(`Expected ${expected} CSV rows, found ${parsed.length}.`);
    const keys = new Set(parsed.map((d) => `${d.key}|${d.year}`));
    if (keys.size !== expected) throw new Error('The CSV has duplicate state and year rows or missing jurisdiction years.');
    for (const year of years) {
      for (const jurisdiction of jurisdictions) {
        if (!keys.has(`${jurisdiction.key}|${year}`)) throw new Error(`Missing ${jurisdiction.key} for ${year}.`);
      }
    }
    if (!geojson?.features?.length) throw new Error('The ABS boundary service returned no boundary features.');
    const boundaryNames = new Set(geojson.features.map((f) => f.properties?.state_name_2021));
    const missing = jurisdictions.filter((j) => !boundaryNames.has(j.key));
    if (missing.length) throw new Error(`ABS boundaries are missing: ${missing.map((d) => d.key).join(', ')}.`);
    return parsed;
  }

  // D3 uses the opposite exterior-ring winding from RFC 7946 GeoJSON. ABS
  // GeoJSON rings can therefore describe the globe's complement to D3 unless
  // rewound before fitting the projection. Rewind only features D3 reads as
  // larger than a hemisphere; their intended state polygons are all small.
  function normalizeBoundaryWinding(boundaryFeatures) {
    return boundaryFeatures.map((feature) => {
      if (d3.geoArea(feature) <= 2 * Math.PI || !feature.geometry) return feature;
      const reverseRings = (polygon) => polygon.map((ring) => [...ring].reverse());
      const geometry = feature.geometry;
      const coordinates = geometry.type === 'Polygon'
        ? reverseRings(geometry.coordinates)
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates.map(reverseRings)
          : geometry.coordinates;
      return { ...feature, geometry: { ...geometry, coordinates } };
    });
  }

  function atYear(year) {
    return yearRows.get(year) || [];
  }

  function seriesFor(name) {
    if (name === 'Australia') {
      return years.map((year) => ({ year, count: d3.sum(atYear(year), (d) => d.count) }));
    }
    return stateRows.get(name) || [];
  }

  function colorScale(year) {
    const max = d3.max(atYear(year), (d) => d.count) || 1;
    return d3.scaleSequential([0, max], d3.interpolateOranges);
  }

  function setTooltipPosition(clientX, clientY) {
    if (controls.tooltip.hidden || !tooltipBounds) return;
    const left = clientX - tooltipBounds.left + 12;
    const top = clientY - tooltipBounds.top + 12;
    controls.tooltip.style.left = `${Math.max(6, Math.min(left, tooltipBounds.width - tooltipSize.width - 6))}px`;
    controls.tooltip.style.top = `${Math.max(6, Math.min(top, tooltipBounds.height - tooltipSize.height - 6))}px`;
  }

  function flushTooltipPosition() {
    tooltipFrame = 0;
    if (tooltipPointer) setTooltipPosition(tooltipPointer.x, tooltipPointer.y);
  }

  function queueTooltipPosition(event) {
    tooltipPointer = { x: event.clientX, y: event.clientY };
    if (!tooltipFrame) tooltipFrame = requestAnimationFrame(flushTooltipPosition);
  }

  function updateTooltipContent() {
    if (!tooltipState) return;
    const jurisdiction = byName.get(tooltipState);
    const record = yearRecordsByYear.get(currentYear)?.get(tooltipState);
    if (!jurisdiction || !record) return;
    const content = `<div class="q3-tooltip-head"><strong>${jurisdiction.key}</strong><small>${record.year}</small></div><span class="q3-tooltip-value"><b>${number(record.count)}</b><em>hospitalisations</em></span>`;
    if (content === tooltipContent) return;
    tooltipContent = content;
    controls.tooltip.innerHTML = content;
    tooltipSize = controls.tooltip.getBoundingClientRect();
    tooltipSize = { width: tooltipSize.width, height: tooltipSize.height };
  }

  function showTooltip(event, feature, keyboard = false) {
    const name = feature.properties.state_name_2021;
    if (!byName.has(name) || !yearRecordsByYear.get(currentYear)?.has(name)) return;
    tooltipState = name;
    controls.tooltip.hidden = false;
    updateTooltipContent();
    tooltipBounds = controls.mapFrame.getBoundingClientRect();
    if (keyboard) {
      const target = event.currentTarget.getBoundingClientRect();
      queueTooltipPosition({ clientX: target.left + target.width / 2, clientY: target.top + target.height / 2 });
    } else {
      queueTooltipPosition(event);
    }
  }

  function hideTooltip() {
    controls.tooltip.hidden = true;
    tooltipState = null;
    tooltipPointer = null;
    if (tooltipFrame) cancelAnimationFrame(tooltipFrame);
    tooltipFrame = 0;
  }

  function updateMapSelection() {
    mapPaths.each(function (feature) {
      const isSelected = feature.properties.state_name_2021 === selected;
      if (this.classList.contains('is-selected') !== isSelected) this.classList.toggle('is-selected', isSelected);
      this.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function updateMapYear(duration = 0) {
    const records = yearRecordsByYear.get(currentYear) || new Map();
    const fill = colorScale(currentYear);
    mapPaths.interrupt('year-fill');
    if (duration > 0) {
      mapPaths.transition('year-fill').duration(duration)
        .attr('fill', (feature) => {
          const record = records.get(feature.properties.state_name_2021);
          return record ? fill(record.count) : '#e5e3dd';
        });
    } else {
      mapPaths.attr('fill', (feature) => {
        const record = records.get(feature.properties.state_name_2021);
        return record ? fill(record.count) : '#e5e3dd';
      });
    }
    mapPaths.each(function (feature) {
      const name = feature.properties.state_name_2021;
      const record = records.get(name);
      const label = `${name}: ${number(record?.count ?? 0)} hospitalisations in ${currentYear}. Activate to select this jurisdiction and update the historical trend.`;
      if (this.getAttribute('aria-label') !== label) this.setAttribute('aria-label', label);
    });
    controls.mapDescription.textContent = `Interactive map of recorded hospitalisations in ${currentYear} across all eight Australian states and territories. Focus a jurisdiction to hear its full name and exact count; activate it with Enter or Space to select it and update the historical trend. Map colours compare recorded counts within this year. Counts are not population-adjusted rates.`;
    if (tooltipState) updateTooltipContent();
  }

  function drawMap() {
    mapPaths = mapLayer.selectAll('path.q3-state-shape')
      .data(mapFeatures, (feature) => feature.properties.state_code_2021)
      .join('path')
      .attr('class', 'q3-state-shape')
      .attr('d', (feature) => feature.svgPath)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .on('pointerenter', (event, feature) => showTooltip(event, feature))
      .on('pointermove', queueTooltipPosition)
      .on('pointerleave', hideTooltip)
      .on('focus', (event, feature) => showTooltip(event, feature, true))
      .on('blur', hideTooltip)
      .on('click', (_, feature) => chooseState(feature.properties.state_name_2021))
      .on('keydown', (event, feature) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          chooseState(feature.properties.state_name_2021);
        }
      });

    mapLayer.selectAll('text.q3-state-label')
      .data(mapFeatures, (feature) => feature.properties.state_code_2021)
      .join('text')
      .attr('class', (feature) => feature.properties.state_name_2021 === 'Australian Capital Territory'
        ? 'q3-state-label q3-state-label-act'
        : 'q3-state-label')
      .attr('x', (feature) => feature.centroid[0] + (feature.properties.state_name_2021 === 'Australian Capital Territory' ? 20 : 0))
      .attr('y', (feature) => feature.centroid[1] - (feature.properties.state_name_2021 === 'Australian Capital Territory' ? 10 : 0))
      .attr('dy', '0.35em')
      .text((feature) => byName.get(feature.properties.state_name_2021)?.short || '');
  }

  function chooseState(name) {
    if (name === selected) return;
    selected = name;
    controls.state.value = name;
    controls.selectedName.textContent = selected;
    updateSelectedCount();
    renderTrend();
    updateMapSelection();
    updateRankingSelection();
    const selectedCount = selected === 'Australia'
      ? d3.sum(atYear(currentYear), (record) => record.count)
      : atYear(currentYear).find((record) => record.key === selected)?.count || 0;
    controls.selectionAnnouncement.textContent = `Selected ${selected}: ${number(selectedCount)} hospitalisations in ${currentYear}. The historical trend now shows ${selected} from 2011 to 2021.`;
  }

  function updateTrendDescription(series) {
    const first = series[0];
    const last = series[series.length - 1];
    const highest = d3.greatest(series, (record) => record.count);
    const lowest = d3.least(series, (record) => record.count);
    const change = last.count - first.count;
    const changeDescription = change > 0
      ? `increased by ${number(change)}`
      : change < 0
        ? `decreased by ${number(Math.abs(change))}`
        : 'remained unchanged';
    const highlighted = series.find((record) => record.year === currentYear);
    trendSvg.attr('aria-label', `Historical annual hospitalisation trend for ${selected}`);
    controls.trendDescription.textContent = `Annual recorded hospitalisations for ${selected} from 2011 to 2021. The count ${changeDescription}, from ${number(first.count)} in 2011 to ${number(last.count)} in 2021. The highest count was ${number(highest.count)} in ${highest.year}; the lowest was ${number(lowest.count)} in ${lowest.year}. The chart highlights ${currentYear}${highlighted ? `, with ${number(highlighted.count)} hospitalisations` : ''}. Counts are not population-adjusted rates.`;
  }

  function renderTrend() {
    const series = seriesFor(selected);
    updateTrendDescription(series);
    const innerWidth = trendWidth - trendMargin.left - trendMargin.right;
    const innerHeight = trendHeight - trendMargin.top - trendMargin.bottom;
    const x = d3.scaleLinear().domain([2011, 2021]).range([0, innerWidth]);
    const y = d3.scaleLinear().domain([0, (d3.max(series, (d) => d.count) || 1) * 1.1]).nice(4).range([innerHeight, 0]);
    const g = trendSvg.selectAll('g.q3-trend-root').data([null]).join('g').attr('class', 'q3-trend-root').attr('transform', `translate(${trendMargin.left},${trendMargin.top})`);
    g.selectAll('.q3-trend-grid').data([null]).join('g').attr('class', 'q3-trend-grid')
      .call(d3.axisLeft(y).ticks(4).tickSize(-innerWidth).tickFormat(''));
    g.selectAll('.q3-trend-y-axis').data([null]).join('g').attr('class', 'q3-trend-axis q3-trend-y-axis')
      .call(d3.axisLeft(y).ticks(4).tickSize(0).tickFormat((v) => d3.format('~s')(v)));
    g.selectAll('.q3-trend-x-axis').data([null]).join('g').attr('class', 'q3-trend-axis q3-trend-x-axis')
      .attr('transform', `translate(0,${innerHeight})`).call(d3.axisBottom(x).tickValues([2011, 2013, 2015, 2017, 2019, 2021]).tickFormat(d3.format('d')).tickSize(0));
    const area = d3.area().x((d) => x(d.year)).y0(innerHeight).y1((d) => y(d.count)).curve(d3.curveMonotoneX);
    const line = d3.line().x((d) => x(d.year)).y((d) => y(d.count)).curve(d3.curveMonotoneX);
    g.selectAll('.q3-trend-area').data([series]).join('path').attr('class', 'q3-trend-area').attr('d', area);
    g.selectAll('.q3-trend-line').data([series]).join('path').attr('class', 'q3-trend-line').attr('d', line);
    trendPoints = g.selectAll('.q3-trend-point').data(series, (d) => d.year).join('circle')
      .attr('class', 'q3-trend-point')
      .attr('cx', (d) => x(d.year)).attr('cy', (d) => y(d.count)).attr('r', 2.5);
    updateTrendMarker();
  }

  function updateTrendMarker() {
    trendPoints.classed('current', (d) => d.year === currentYear)
      .attr('r', (d) => d.year === currentYear ? 4.5 : 2.5);
  }

  function renderRanking() {
    const sorted = [...atYear(currentYear)];
    if (controls.rankingOrder.value === 'low-to-high') {
      sorted.sort((a, b) => d3.ascending(a.count, b.count));
    } else if (controls.rankingOrder.value === 'alphabetical') {
      sorted.sort((a, b) => d3.ascending(a.key, b.key));
    } else {
      sorted.sort((a, b) => d3.descending(a.count, b.count));
    }
    rankingRows = d3.select(controls.ranking).selectAll('li').data(sorted, (d) => d.key).join((enter) => {
      const item = enter.append('li');
      const button = item.append('button').attr('type', 'button').attr('class', 'q3-rank-select');
      button.append('span').attr('class', 'rank');
      button.append('span').attr('class', 'rank-name');
      button.append('strong');
      button.on('click', (_, d) => chooseState(d.key));
      return item;
    });
    rankingRows.order();
    rankingRows.select('.q3-rank-select')
      .attr('aria-label', (d, i) => `Select ${d.key}, position ${i + 1} of ${sorted.length} in the current order, ${number(d.count)} hospitalisations in ${currentYear}`)
      .select('.rank').text((d, i) => String(i + 1).padStart(2, '0'));
    rankingRows.select('.rank-name').text((d) => d.key);
    rankingRows.select('strong').text((d) => number(d.count));
    updateRankingSelection();
  }

  function updateRankingSelection() {
    rankingRows.each(function (d) {
      const isSelected = selected === d.key;
      if (this.classList.contains('is-selected') !== isSelected) this.classList.toggle('is-selected', isSelected);
      this.querySelector('.q3-rank-select')?.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function renderInsights() {
    const yearRows = [...atYear(currentYear)].sort((a, b) => d3.descending(a.count, b.count));
    const total = d3.sum(yearRows, (d) => d.count);
    const highest = yearRows[0];
    const lowest = yearRows[yearRows.length - 1];
    const insights = [
      `<li><strong>${highest.key}</strong> has the highest count in ${currentYear}: ${number(highest.count)} (${d3.format('.1%')(highest.count / total)} of the eight-jurisdiction total).</li>`,
      `<li><strong>${lowest.key}</strong> has the lowest count: ${number(lowest.count)} hospitalisations.</li>`,
    ];
    if (currentYear > years[0]) {
      const previous = new Map(atYear(currentYear - 1).map((d) => [d.key, d.count]));
      const changes = yearRows.map((d) => ({ ...d, change: d.count - previous.get(d.key) }));
      const biggestRise = d3.greatest(changes, (d) => d.change);
      const biggestDrop = d3.least(changes, (d) => d.change);
      insights.push(`<li>Since ${currentYear - 1}, the largest increase is in <strong>${biggestRise.key}</strong> (+${number(biggestRise.change)}); the largest decrease is in <strong>${biggestDrop.key}</strong> (${number(biggestDrop.change)}).</li>`);
    }
    controls.insights.innerHTML = `<ul class="q3-insight-copy">${insights.join('')}</ul>`;
  }

  function updateSelectedCount() {
    const selectedValue = selected === 'Australia'
      ? d3.sum(atYear(currentYear), (d) => d.count)
      : atYear(currentYear).find((d) => d.key === selected)?.count;
    controls.selectedCount.innerHTML = `${number(selectedValue || 0)}<small>hospitalisations in ${currentYear}</small>`;
  }

  function animateYearIndicator(element, year, duration) {
    const indicator = d3.select(element).interrupt('year-indicator');
    if (!duration) {
      indicator.text(year).style('opacity', null);
      return;
    }
    const fadeDuration = Math.min(140, duration / 4);
    indicator.transition('year-indicator').duration(fadeDuration).style('opacity', 0)
      .on('end', function () {
        this.textContent = year;
        d3.select(this).transition('year-indicator').duration(fadeDuration).style('opacity', 1);
      });
  }

  function syncYearControls() {
    controls.previous.disabled = currentYear <= years[0];
    controls.next.disabled = currentYear >= years[years.length - 1];
  }

  function renderYear(duration = 0) {
    controls.year.value = currentYear;
    animateYearIndicator(controls.yearLabel, currentYear, duration);
    animateYearIndicator(controls.mapYear, currentYear, duration);
    animateYearIndicator(controls.rankingYear, currentYear, duration);
    updateMapYear(duration);
    updateSelectedCount();
    updateTrendDescription(seriesFor(selected));
    updateTrendMarker();
    renderRanking();
    renderInsights();
    syncYearControls();
  }

  function selectYear(year, duration = Number(controls.speed.value)) {
    currentYear = Math.max(years[0], Math.min(years[years.length - 1], Number(year)));
    renderYear(duration);
  }

  function render() {
    controls.selectedName.textContent = selected;
    drawMap();
    updateMapSelection();
    renderTrend();
    renderYear();
  }

  function pause() {
    if (timer) timer.stop();
    timer = null;
    controls.play.disabled = false;
    controls.pause.disabled = true;
    controls.playStatus.textContent = 'Paused';
  }

  function play() {
    if (timer) return;
    if (currentYear >= years[years.length - 1]) {
      selectYear(years[0], 0);
    }
    controls.play.disabled = true;
    controls.pause.disabled = false;
    controls.playStatus.textContent = 'Playing';
    const speed = Number(controls.speed.value);
    timer = d3.interval(() => {
      if (currentYear >= years[years.length - 1]) { pause(); return; }
      selectYear(currentYear + 1, speed);
      if (currentYear === years[years.length - 1]) {
        timer.stop();
        timer = null;
        controls.play.disabled = false;
        controls.pause.disabled = true;
        controls.playStatus.textContent = 'Complete';
      }
    }, speed);
  }

  controls.year.addEventListener('input', () => {
    pause();
    selectYear(Number(controls.year.value));
  });
  controls.previous.addEventListener('click', () => {
    pause();
    selectYear(currentYear - 1);
  });
  controls.next.addEventListener('click', () => {
    pause();
    selectYear(currentYear + 1);
  });
  controls.speed.addEventListener('change', () => {
    if (!timer) return;
    pause();
    play();
  });
  controls.state.addEventListener('change', () => chooseState(controls.state.value));
  controls.rankingOrder.addEventListener('change', renderRanking);
  controls.play.addEventListener('click', play);
  controls.pause.addEventListener('click', pause);
  controls.reset.addEventListener('click', () => {
    pause();
    selectYear(years[0]);
    chooseState('Australia');
  });

  window.addEventListener('resize', () => {
    if (controls.tooltip.hidden) return;
    tooltipBounds = controls.mapFrame.getBoundingClientRect();
    if (tooltipPointer && !tooltipFrame) tooltipFrame = requestAnimationFrame(flushTooltipPosition);
  });

  Promise.all([d3.csv(csvUrl), d3.json(boundaryUrl)])
    .then(([csv, geojson]) => {
      rows = validateData(csv, geojson);
      yearRows = new Map(years.map((year) => [year, rows.filter((row) => row.year === year)]));
      yearRecordsByYear = new Map(years.map((year) => [year, new Map(yearRows.get(year).map((row) => [row.key, row]))]));
      stateRows = new Map(jurisdictions.map((jurisdiction) => [
        jurisdiction.key,
        rows.filter((row) => row.key === jurisdiction.key).sort((a, b) => a.year - b.year),
      ]));
      features = normalizeBoundaryWinding(geojson.features);
      const shownFeatures = features.filter((feature) => byName.has(feature.properties?.state_name_2021));
      mapProjection = d3.geoMercator().fitExtent([[20, 14], [mapWidth - 20, mapHeight - 14]], { type: 'FeatureCollection', features: shownFeatures });
      mapPath = d3.geoPath(mapProjection);
      mapFeatures = shownFeatures.map((feature) => ({
        ...feature,
        svgPath: mapPath(feature),
        centroid: mapPath.centroid(feature),
      }));
      controls.state.innerHTML = `<option value="Australia">Australia (all eight)</option>${jurisdictions.map((d) => `<option value="${d.key}">${d.key}</option>`).join('')}`;
      setStatus(`Loaded ${rows.length} verified annual records across all eight jurisdictions and ${shownFeatures.length} ABS boundaries.`);
      render();
    })
    .catch((error) => {
      console.error('Q3 data could not be loaded:', error);
      setStatus(`Q3 could not load: ${error.message} Check the local server and ABS boundary service connection.`, true);
    });
})();

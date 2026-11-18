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
    insights: root.querySelector('#q3-insights'),
    status: root.querySelector('#q3-status'),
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
  let selected = 'Australia';
  let currentYear = 2011;
  let timer = null;
  let mapProjection;
  let mapPath;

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
    return rows.filter((d) => d.year === year);
  }

  function seriesFor(name) {
    if (name === 'Australia') {
      return years.map((year) => ({ year, count: d3.sum(rows.filter((d) => d.year === year), (d) => d.count) }));
    }
    return rows.filter((d) => d.key === name).sort((a, b) => a.year - b.year);
  }

  function colorScale(year) {
    const max = d3.max(atYear(year), (d) => d.count) || 1;
    return d3.scaleSequential([0, max], d3.interpolateOranges);
  }

  function showTooltip(event, feature, record) {
    const p = feature.properties;
    const jurisdiction = byName.get(p.state_name_2021);
    if (!jurisdiction || !record) return;
    controls.tooltip.innerHTML = `<div class="q3-tooltip-head"><strong>${jurisdiction.key}</strong><small>${record.year}</small></div><span class="q3-tooltip-value"><b>${number(record.count)}</b><em>hospitalisations</em></span>`;
    controls.tooltip.hidden = false;
    const [x, y] = d3.pointer(event, controls.mapFrame);
    const bounds = controls.mapFrame.getBoundingClientRect();
    controls.tooltip.style.left = `${Math.max(6, Math.min(x + 12, bounds.width - controls.tooltip.offsetWidth - 6))}px`;
    controls.tooltip.style.top = `${Math.max(6, Math.min(y + 12, bounds.height - controls.tooltip.offsetHeight - 6))}px`;
  }

  function hideTooltip() {
    controls.tooltip.hidden = true;
  }

  function chooseState(name) {
    selected = name;
    controls.state.value = name;
    render();
  }

  function renderMap() {
    const yearRows = atYear(currentYear);
    const records = new Map(yearRows.map((d) => [d.key, d]));
    const fill = colorScale(currentYear);
    const geoFeatures = features.filter((feature) => byName.has(feature.properties?.state_name_2021));
    const shapes = mapLayer.selectAll('path').data(geoFeatures, (d) => d.properties.state_code_2021);
    shapes.exit().remove();
    const entered = shapes.enter().append('path').attr('class', 'q3-state-shape').attr('d', mapPath);
    const merged = entered.merge(shapes)
      .attr('fill', (feature) => {
        const record = records.get(feature.properties.state_name_2021);
        return record ? fill(record.count) : '#e5e3dd';
      })
      .classed('is-selected', (feature) => feature.properties.state_name_2021 === selected)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-label', (feature) => {
        const record = records.get(feature.properties.state_name_2021);
        return `${feature.properties.state_name_2021}, ${number(record?.count || 0)} hospitalisations in ${currentYear}. Select to view historical trend.`;
      })
      .on('pointerenter', (event, feature) => showTooltip(event, feature, records.get(feature.properties.state_name_2021)))
      .on('pointermove', (event, feature) => showTooltip(event, feature, records.get(feature.properties.state_name_2021)))
      .on('pointerleave', hideTooltip)
      .on('focus', (event, feature) => showTooltip(event, feature, records.get(feature.properties.state_name_2021)))
      .on('blur', hideTooltip)
      .on('click', (event, feature) => chooseState(feature.properties.state_name_2021))
      .on('keydown', (event, feature) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          chooseState(feature.properties.state_name_2021);
        }
      });
    const labels = mapLayer.selectAll('text.q3-state-label')
      .data(geoFeatures, (feature) => feature.properties.state_code_2021)
      .join((enter) => enter.append('text')
        .attr('class', (feature) => feature.properties.state_name_2021 === 'Australian Capital Territory'
          ? 'q3-state-label q3-state-label-act'
          : 'q3-state-label')
        .attr('x', (feature) => mapPath.centroid(feature)[0] + (feature.properties.state_name_2021 === 'Australian Capital Territory' ? 20 : 0))
        .attr('y', (feature) => mapPath.centroid(feature)[1] - (feature.properties.state_name_2021 === 'Australian Capital Territory' ? 10 : 0))
        .attr('dy', '0.35em')
        .text((feature) => byName.get(feature.properties.state_name_2021)?.short || ''));
  }

  function renderTrend() {
    const series = seriesFor(selected);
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
    g.selectAll('.q3-trend-point').data(series, (d) => d.year).join('circle').attr('class', (d) => `q3-trend-point${d.year === currentYear ? ' current' : ''}`)
      .attr('cx', (d) => x(d.year)).attr('cy', (d) => y(d.count)).attr('r', (d) => d.year === currentYear ? 4.5 : 2.5);
  }

  function renderRanking() {
    const sorted = [...atYear(currentYear)].sort((a, b) => d3.descending(a.count, b.count));
    const list = d3.select(controls.ranking).selectAll('li').data(sorted, (d) => d.key).join('li')
      .classed('is-selected', (d) => selected === d.key)
      .attr('aria-current', (d) => selected === d.key ? 'true' : null)
      .on('click', (_, d) => chooseState(d.key));
    list.html((d, i) => `<span class="rank">${String(i + 1).padStart(2, '0')}</span><span class="rank-name">${d.key}</span><strong>${number(d.count)}</strong>`)
      .attr('tabindex', 0).attr('role', 'button').attr('aria-label', (d) => `Select ${d.key}, rank ${sorted.findIndex((row) => row.key === d.key) + 1}, ${number(d.count)} hospitalisations`)
      .on('keydown', (event, d) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); chooseState(d.key); } });
  }

  function renderInsights() {
    const yearRows = [...atYear(currentYear)].sort((a, b) => d3.descending(a.count, b.count));
    const total = d3.sum(yearRows, (d) => d.count);
    const highest = yearRows[0];
    const lowest = yearRows[yearRows.length - 1];
    const insights = [
      `<p><strong>${highest.key}</strong> has the highest count in ${currentYear}: ${number(highest.count)} (${d3.format('.1%')(highest.count / total)} of the eight-jurisdiction total).</p>`,
      `<p><strong>${lowest.key}</strong> has the lowest count: ${number(lowest.count)} hospitalisations.</p>`,
    ];
    if (currentYear > years[0]) {
      const previous = new Map(atYear(currentYear - 1).map((d) => [d.key, d.count]));
      const changes = yearRows.map((d) => ({ ...d, change: d.count - previous.get(d.key) }));
      const biggestRise = d3.greatest(changes, (d) => d.change);
      const biggestDrop = d3.least(changes, (d) => d.change);
      insights.push(`<p>Since ${currentYear - 1}, the largest increase is in <strong>${biggestRise.key}</strong> (+${number(biggestRise.change)}); the largest decrease is in <strong>${biggestDrop.key}</strong> (${number(biggestDrop.change)}).</p>`);
    }
    controls.insights.innerHTML = `<div class="q3-insight-copy">${insights.join('')}</div>`;
  }

  function render() {
    controls.year.value = currentYear;
    controls.yearLabel.textContent = currentYear;
    controls.mapYear.textContent = currentYear;
    controls.selectedName.textContent = selected;
    const selectedValue = selected === 'Australia'
      ? d3.sum(atYear(currentYear), (d) => d.count)
      : atYear(currentYear).find((d) => d.key === selected)?.count;
    controls.selectedCount.innerHTML = `${number(selectedValue || 0)}<small>hospitalisations in ${currentYear}</small>`;
    renderMap();
    renderTrend();
    renderRanking();
    renderInsights();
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
    if (currentYear >= years[years.length - 1]) currentYear = years[0];
    render();
    controls.play.disabled = true;
    controls.pause.disabled = false;
    controls.playStatus.textContent = 'Playing';
    timer = d3.interval(() => {
      if (currentYear >= years[years.length - 1]) { pause(); return; }
      currentYear += 1;
      render();
      if (currentYear === years[years.length - 1]) {
        timer.stop();
        timer = null;
        controls.play.disabled = false;
        controls.pause.disabled = true;
        controls.playStatus.textContent = 'Complete';
      }
    }, 1000);
  }

  controls.year.addEventListener('input', () => {
    pause();
    currentYear = Number(controls.year.value);
    render();
  });
  controls.state.addEventListener('change', () => chooseState(controls.state.value));
  controls.play.addEventListener('click', play);
  controls.pause.addEventListener('click', pause);
  controls.reset.addEventListener('click', () => {
    pause();
    currentYear = years[0];
    chooseState('Australia');
  });

  Promise.all([d3.csv(csvUrl), d3.json(boundaryUrl)])
    .then(([csv, geojson]) => {
      rows = validateData(csv, geojson);
      features = normalizeBoundaryWinding(geojson.features);
      const shownFeatures = features.filter((feature) => byName.has(feature.properties?.state_name_2021));
      mapProjection = d3.geoMercator().fitExtent([[20, 14], [mapWidth - 20, mapHeight - 14]], { type: 'FeatureCollection', features: shownFeatures });
      mapPath = d3.geoPath(mapProjection);
      controls.state.innerHTML = `<option value="Australia">Australia (all eight)</option>${jurisdictions.map((d) => `<option value="${d.key}">${d.key}</option>`).join('')}`;
      setStatus(`Loaded ${rows.length} verified annual records across all eight jurisdictions and ${shownFeatures.length} ABS boundaries.`);
      render();
    })
    .catch((error) => {
      console.error('Q3 data could not be loaded:', error);
      setStatus(`Q3 could not load: ${error.message} Check the local server and ABS boundary service connection.`, true);
    });
})();

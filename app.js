const state = {
  raw: [],
  businessRows: [],
  filteredBusinessRows: [],
  filteredExpenseRows: [],
  charts: {},
  activePage: 'resumen'
};

const CLIENT_FIELD_CANDIDATES = [
  'principal_cliente',
  'principalCliente',
  'cliente_principal',
  'ClientePrincipal',
  'cliente',
  'Cliente',
  'NombreCliente',
  'nombre_cliente',
  'RazonSocialCliente',
  'CoP'
];

const formatCurrency = value => new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0
}).format(Number(value || 0));

const formatNumber = value => new Intl.NumberFormat('es-CL', {
  maximumFractionDigits: 0
}).format(Number(value || 0));

const parseNumber = value => {
  if (value === null || value === undefined || value === '') return 0;
  const num = Number(String(value).replace(/\s/g, '').replace(/,/g, '.'));
  return Number.isFinite(num) ? num : 0;
};

const safeText = value => (value === null || value === undefined || value === '' || value === 'None') ? 'Sin dato' : String(value);

function getPrincipalClient(row) {
  for (const field of CLIENT_FIELD_CANDIDATES) {
    if (field in row && safeText(row[field]) !== 'Sin dato') {
      return safeText(row[field]);
    }
  }
  return 'Sin dato';
}

function getBusinessKey(row) {
  return row.EventoID || row.external_id || row.NombreID || row.nombre_negocio || row.NombreNegocio || `fila-${Math.random()}`;
}

function normalizeExpenseRows(rows) {
  return rows.map((row, index) => ({
    rowIndex: index,
    key: getBusinessKey(row),
    EventoID: safeText(row.EventoID || row.external_id || row.NombreID),
    nombre: safeText(row.NombreNegocio || row.nombre_negocio || row.NombreID),
    area_negocio: safeText(row.area_negocio),
    categoriaEvento: safeText(row.CategoriaEvento2 || row.CategoriaEvento),
    estado: safeText(row.estadonv),
    principalCliente: getPrincipalClient(row),
    categoriaGasto: safeText(row.categoria || row.itemNombreGasto || row.itemNombre),
    gasto: parseNumber(row.Gastos),
    presupuesto: parseNumber(row.GastosPresupuestados),
    ingreso: parseNumber(row.ingreso_total_neto_prorrateado),
    facturado: parseNumber(row.Facturado)
  }));
}

function aggregateBusinesses(rows) {
  const map = new Map();

  rows.forEach(row => {
    const key = getBusinessKey(row);

    if (!map.has(key)) {
      map.set(key, {
        key,
        EventoID: safeText(row.EventoID),
        nombre: safeText(row.NombreNegocio || row.nombre_negocio || row.NombreID),
        area_negocio: safeText(row.area_negocio),
        categoriaEvento: safeText(row.CategoriaEvento2 || row.CategoriaEvento),
        estado: safeText(row.estadonv),
        fechaNegocio: safeText(row.fechaNegocio),
        fechaAsignacion: safeText(row.fechaAsignacion),
        principalCliente: getPrincipalClient(row),
        ingreso: 0,
        ingresoProrrateado: 0,
        facturado: parseNumber(row.Facturado),
        gasto: 0,
        presupuesto: 0,
        categoriasGasto: {},
        documentos: 0
      });
    }

    const item = map.get(key);
    item.ingreso += parseNumber(row.ingreso_total_neto_prorrateado);
    item.ingresoProrrateado += parseNumber(row.ingreso_total_neto_prorrateado);
    item.facturado = Math.max(item.facturado, parseNumber(row.Facturado));
    item.gasto += parseNumber(row.Gastos);
    item.presupuesto += parseNumber(row.GastosPresupuestados);
    item.documentos += row.idGastoVenta ? 1 : 0;

    const clientCandidate = getPrincipalClient(row);
    if (item.principalCliente === 'Sin dato' && clientCandidate !== 'Sin dato') {
      item.principalCliente = clientCandidate;
    }

    if (item.fechaAsignacion === 'Sin dato' && safeText(row.fechaAsignacion) !== 'Sin dato') {
      item.fechaAsignacion = safeText(row.fechaAsignacion);
    }

    const cat = safeText(row.categoria || row.itemNombreGasto || row.itemNombre);
    const gastoLinea = parseNumber(row.Gastos);
    if (gastoLinea > 0) {
      item.categoriasGasto[cat] = (item.categoriasGasto[cat] || 0) + gastoLinea;
    }
  });

  return Array.from(map.values()).map(item => {
    const margen = item.ingreso - item.gasto;
    const desviacion = item.presupuesto ? item.gasto - item.presupuesto : 0;
    const margenPct = item.ingreso ? margen / item.ingreso : 0;
    const topCategoria = Object.entries(item.categoriasGasto)
      .sort((a, b) => b[1] - a[1])[0]?.[0] || 'Sin gasto';

    return {
      ...item,
      margen,
      desviacion,
      margenPct,
      topCategoria
    };
  }).sort((a, b) => b.ingreso - a.ingreso);
}

function uniqueOptions(rows, field) {
  const values = Array.from(new Set(rows.map(r => safeText(r[field]))))
    .filter(v => v !== 'Todos')
    .sort((a, b) => a.localeCompare(b, 'es'));

  return ['Todos', ...values];
}

function fillSelect(selectId, options) {
  const select = document.getElementById(selectId);
  select.innerHTML = options.map(opt => `<option value="${opt}">${opt}</option>`).join('');
  select.value = 'Todos';
}

function currentFilters() {
  return {
    area: document.getElementById('filterArea').value,
    categoria: document.getElementById('filterCategoria').value,
    cliente: document.getElementById('filterCliente').value,
    estado: document.getElementById('filterEstado').value,
    search: document.getElementById('searchInput').value.trim().toLowerCase()
  };
}

function applyFilters() {
  const { area, categoria, cliente, estado, search } = currentFilters();

  state.filteredBusinessRows = state.businessRows.filter(row => {
    const passArea = area === 'Todos' || row.area_negocio === area;
    const passCategoria = categoria === 'Todos' || row.categoriaEvento === categoria;
    const passCliente = cliente === 'Todos' || row.principalCliente === cliente;
    const passEstado = estado === 'Todos' || row.estado === estado;
    const haystack = `${row.nombre} ${row.EventoID} ${row.categoriaEvento} ${row.area_negocio} ${row.principalCliente}`.toLowerCase();
    const passSearch = !search || haystack.includes(search);
    return passArea && passCategoria && passCliente && passEstado && passSearch;
  });

  const visibleKeys = new Set(state.filteredBusinessRows.map(row => row.key));
  state.filteredExpenseRows = normalizeExpenseRows(state.raw).filter(row => visibleKeys.has(row.key));

  renderDashboard();
}

function renderSummaryCards(rows) {
  const totalIngreso = rows.reduce((acc, row) => acc + row.ingreso, 0);
  const totalFacturado = rows.reduce((acc, row) => acc + row.facturado, 0);
  const totalGasto = rows.reduce((acc, row) => acc + row.gasto, 0);
  const totalPresupuesto = rows.reduce((acc, row) => acc + row.presupuesto, 0);
  const totalMargen = totalIngreso - totalGasto;
  const margenPct = totalIngreso ? totalMargen / totalIngreso : 0;
  const facturadoPct = totalIngreso ? totalFacturado / totalIngreso : 0;

  const topBusiness = [...rows].sort((a, b) => b.ingreso - a.ingreso)[0];
  const clientSummary = Object.values(rows.reduce((acc, row) => {
    const key = row.principalCliente;
    if (!acc[key]) acc[key] = { name: key, ingreso: 0, negocios: 0 };
    acc[key].ingreso += row.ingreso;
    acc[key].negocios += 1;
    return acc;
  }, {})).sort((a, b) => b.ingreso - a.ingreso)[0];

  const cards = [
    { label: 'Ingreso total', value: compactCurrency(totalIngreso), sub: `${formatNumber(rows.length)} negocios visibles` },
    { label: 'Facturado', value: compactCurrency(totalFacturado), sub: `Sobre ingreso: ${(facturadoPct * 100).toFixed(1)}%` },
    { label: 'Gasto total', value: compactCurrency(totalGasto), sub: `Presupuesto: ${compactCurrency(totalPresupuesto)}` },
    { label: 'Margen', value: compactCurrency(totalMargen), sub: `Margen %: ${(margenPct * 100).toFixed(1)}%` },
    { label: 'Top negocio', value: topBusiness ? topBusiness.nombre : 'Sin dato', sub: topBusiness ? topBusiness.EventoID : 'Sin datos' },
    { label: 'Top cliente', value: clientSummary?.name || 'Sin dato', sub: clientSummary ? `${formatNumber(clientSummary.negocios)} negocios` : 'Sin datos' }
  ];

  document.getElementById('summaryCards').innerHTML = cards.map(card => `
    <article class="summary-card">
      <div class="label">${card.label}</div>
      <div class="value">${card.value}</div>
      <div class="sub">${card.sub}</div>
    </article>
  `).join('');
}

function destroyChart(name) {
  if (state.charts[name]) state.charts[name].destroy();
}

function buildBarChart(canvasId, chartName, labels, datasets, horizontal = false) {
  destroyChart(chartName);
  const ctx = document.getElementById(canvasId);
  state.charts[chartName] = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets },
    options: commonChartOptions(horizontal)
  });
}

function renderBusinessChart(rows) {
  const top = [...rows].sort((a, b) => b.ingreso - a.ingreso).slice(0, 8);
  buildBarChart(
    'businessChart',
    'businessChart',
    top.map(r => r.EventoID),
    [
      { label: 'Ingreso', data: top.map(r => r.ingreso), backgroundColor: 'rgba(124,156,255,0.75)', borderRadius: 8 },
      { label: 'Gasto', data: top.map(r => r.gasto), backgroundColor: 'rgba(255,107,129,0.75)', borderRadius: 8 },
      { label: 'Margen', data: top.map(r => r.margen), backgroundColor: 'rgba(77,226,197,0.75)', borderRadius: 8 }
    ],
    false
  );
}

function renderCategoryChart(rows) {
  const categoryMap = {};
  rows.forEach(row => {
    Object.entries(row.categoriasGasto).forEach(([cat, value]) => {
      categoryMap[cat] = (categoryMap[cat] || 0) + value;
    });
  });
  const top = Object.entries(categoryMap).sort((a, b) => b[1] - a[1]).slice(0, 8);
  buildBarChart(
    'categoryChart',
    'categoryChart',
    top.map(([label]) => label),
    [{ label: 'Gasto', data: top.map(([, value]) => value), backgroundColor: 'rgba(255,191,105,0.8)', borderRadius: 8 }],
    true
  );
}

function renderClientChart(rows) {
  const clientMap = rows.reduce((acc, row) => {
    acc[row.principalCliente] = (acc[row.principalCliente] || 0) + row.ingreso;
    return acc;
  }, {});
  const top = Object.entries(clientMap).sort((a, b) => b[1] - a[1]).slice(0, 8);
  buildBarChart(
    'clientChart',
    'clientChart',
    top.map(([label]) => label),
    [{ label: 'Ingreso', data: top.map(([, value]) => value), backgroundColor: 'rgba(77,226,197,0.78)', borderRadius: 8 }],
    true
  );
}

function renderVarianceChart(rows) {
  const top = [...rows]
    .sort((a, b) => Math.abs(b.desviacion) - Math.abs(a.desviacion))
    .slice(0, 8);

  buildBarChart(
    'varianceChart',
    'varianceChart',
    top.map(r => r.EventoID),
    [{ label: 'Desviación', data: top.map(r => r.desviacion), backgroundColor: 'rgba(159,122,234,0.78)', borderRadius: 8 }],
    false
  );
}

function renderStatusChart(rows) {
  destroyChart('statusChart');
  const statusMap = rows.reduce((acc, row) => {
    acc[row.estado] = (acc[row.estado] || 0) + 1;
    return acc;
  }, {});
  const labels = Object.keys(statusMap);
  const values = Object.values(statusMap);
  const ctx = document.getElementById('statusChart');
  state.charts.statusChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: ['#7c9cff', '#4de2c5', '#ffbf69', '#ff6b81', '#9f7aea', '#4fd1c5'],
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#eef2ff' } }
      }
    }
  });
}

function commonChartOptions(horizontal = false) {
  return {
    indexAxis: horizontal ? 'y' : 'x',
    responsive: true,
    maintainAspectRatio: false,
    scales: {
      x: {
        ticks: {
          color: '#aab3cf',
          callback: value => (horizontal ? compactCurrency(value) : value)
        },
        grid: { color: 'rgba(255,255,255,0.06)' }
      },
      y: {
        ticks: {
          color: '#aab3cf',
          callback: value => (horizontal ? value : compactCurrency(value))
        },
        grid: { color: 'rgba(255,255,255,0.03)' }
      }
    },
    plugins: {
      legend: { labels: { color: '#eef2ff' } },
      tooltip: {
        callbacks: {
          label: context => `${context.dataset.label}: ${formatCurrency(context.raw)}`
        }
      }
    }
  };
}

function compactCurrency(value) {
  const num = Number(value || 0);
  if (Math.abs(num) >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(1)}B`;
  if (Math.abs(num) >= 1_000_000) return `$${(num / 1_000_000).toFixed(1)}M`;
  if (Math.abs(num) >= 1_000) return `$${(num / 1_000).toFixed(0)}K`;
  return `$${num}`;
}

function truncateText(text, max = 26) {
  const value = safeText(text);
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function heatColor(value, max) {
  if (!value || !max) return 'rgba(255,255,255,0.02)';
  const ratio = Math.max(0, Math.min(1, value / max));
  const alpha = 0.12 + (ratio * 0.83);
  return `rgba(124,156,255,${alpha.toFixed(3)})`;
}

function buildExpenseMatrix(rows) {
  const categoryMap = new Map();
  const eventNameByKey = new Map();

  rows.forEach(row => {
    const eventKey = row.nombre;
    eventNameByKey.set(eventKey, row.nombre);
    if (!categoryMap.has(row.categoriaGasto)) categoryMap.set(row.categoriaGasto, new Map());
    const eventMap = categoryMap.get(row.categoriaGasto);
    const current = eventMap.get(eventKey) || { gasto: 0, presupuesto: 0 };
    current.gasto += row.gasto;
    current.presupuesto += row.presupuesto;
    eventMap.set(eventKey, current);
  });

  const eventTotals = Array.from(eventNameByKey.keys()).map(eventName => ({
    eventName,
    gasto: rows.filter(row => row.nombre === eventName).reduce((sum, row) => sum + row.gasto, 0)
  })).sort((a, b) => b.gasto - a.gasto);

  const events = eventTotals.map(item => item.eventName);
  const categories = Array.from(categoryMap.keys())
    .sort((a, b) => {
      const aTotal = Array.from(categoryMap.get(a).values()).reduce((sum, item) => sum + item.gasto, 0);
      const bTotal = Array.from(categoryMap.get(b).values()).reduce((sum, item) => sum + item.gasto, 0);
      return bTotal - aTotal;
    });

  const maxValue = Math.max(0, ...rows.map(row => row.gasto));

  return { categoryMap, events, categories, maxValue };
}

function renderExpenseMatrix(rows) {
  const wrapper = document.getElementById('expenseMatrixWrapper');
  const summary = document.getElementById('expenseMatrixSummary');

  if (!rows.length) {
    summary.innerHTML = '';
    wrapper.innerHTML = '<div class="empty-state">No hay líneas de gasto para construir la matriz con los filtros actuales.</div>';
    return;
  }

  const { categoryMap, events, categories, maxValue } = buildExpenseMatrix(rows);
  const totalGasto = rows.reduce((sum, row) => sum + row.gasto, 0);
  const totalPresupuesto = rows.reduce((sum, row) => sum + row.presupuesto, 0);

  summary.innerHTML = `
    <div class="matrix-chip"><strong>${formatNumber(categories.length)}</strong> categorías de gasto</div>
    <div class="matrix-chip"><strong>${formatNumber(events.length)}</strong> eventos visibles</div>
    <div class="matrix-chip"><strong>${formatCurrency(totalGasto)}</strong> gasto total visible</div>
    <div class="matrix-chip"><strong>${formatCurrency(totalPresupuesto)}</strong> presupuesto visible</div>
  `;

  const header = events.map(eventName => `
    <th class="heatmap-col-title" title="${eventName}">${truncateText(eventName, 28)}</th>
  `).join('');

  const body = categories.map(category => {
    const eventMap = categoryMap.get(category) || new Map();
    const cells = events.map(eventName => {
      const cell = eventMap.get(eventName) || { gasto: 0, presupuesto: 0 };
      const bg = heatColor(cell.gasto, maxValue);
      const cellClass = cell.gasto > 0 ? 'heatmap-cell' : 'heatmap-cell is-zero';
      const meta = cell.presupuesto > 0 ? `Ppto ${compactCurrency(cell.presupuesto)}` : '—';
      return `
        <td class="${cellClass}" style="background:${bg}" title="${category} · ${eventName} · Gasto ${formatCurrency(cell.gasto)} · Presupuesto ${formatCurrency(cell.presupuesto)}">
          <span class="heatmap-value">${cell.gasto > 0 ? compactCurrency(cell.gasto) : '—'}</span>
          <span class="heatmap-meta">${meta}</span>
        </td>
      `;
    }).join('');

    return `
      <tr>
        <th>${category}</th>
        ${cells}
      </tr>
    `;
  }).join('');

  wrapper.innerHTML = `
    <table class="heatmap-table">
      <thead>
        <tr>
          <th>Categoría gasto</th>
          ${header}
        </tr>
      </thead>
      <tbody>
        ${body}
      </tbody>
    </table>
  `;
}

function renderExpenseTable(rows) {
  const tbody = document.getElementById('expenseTableBody');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="muted">No hay gastos visibles con los filtros actuales.</td></tr>';
    return;
  }

  const grouped = new Map();
  rows.forEach(row => {
    if (!grouped.has(row.categoriaGasto)) {
      grouped.set(row.categoriaGasto, { categoria: row.categoriaGasto, gasto: 0, presupuesto: 0, eventos: new Set() });
    }
    const item = grouped.get(row.categoriaGasto);
    item.gasto += row.gasto;
    item.presupuesto += row.presupuesto;
    item.eventos.add(row.nombre);
  });

  const items = Array.from(grouped.values())
    .map(item => ({ ...item, desviacion: item.gasto - item.presupuesto, eventosCount: item.eventos.size }))
    .sort((a, b) => b.gasto - a.gasto)
    .slice(0, 20);

  tbody.innerHTML = items.map(item => {
    const devClass = item.desviacion > 0 ? 'negative' : item.desviacion < 0 ? 'positive' : 'neutral';
    return `
      <tr>
        <td>${item.categoria}</td>
        <td>${formatCurrency(item.gasto)}</td>
        <td>${formatCurrency(item.presupuesto)}</td>
        <td class="${devClass}">${formatCurrency(item.desviacion)}</td>
        <td>${formatNumber(item.eventosCount)}</td>
      </tr>
    `;
  }).join('');
}

function renderAlerts(rows) {
  const alerts = rows
    .filter(row => row.margen < 0 || (row.presupuesto > 0 && row.gasto > row.presupuesto))
    .sort((a, b) => (Math.abs(b.desviacion) + Math.abs(b.margen)) - (Math.abs(a.desviacion) + Math.abs(a.margen)))
    .slice(0, 8);

  const container = document.getElementById('alertsList');
  if (!alerts.length) {
    container.innerHTML = '<div class="alert-empty">No hay alertas para los filtros actuales.</div>';
    return;
  }

  container.innerHTML = alerts.map(row => {
    const flags = [];
    if (row.margen < 0) flags.push(`Margen negativo: ${formatCurrency(row.margen)}`);
    if (row.presupuesto > 0 && row.gasto > row.presupuesto) flags.push(`Sobrepresupuesto: ${formatCurrency(row.desviacion)}`);
    return `
      <div class="alert-item">
        <strong>${row.EventoID} · ${row.nombre}</strong>
        <div class="muted">${row.principalCliente} · ${row.area_negocio} · ${row.categoriaEvento} · ${row.estado}</div>
        <div>${flags.join(' · ')}</div>
      </div>
    `;
  }).join('');
}

function renderSummaryBusinessTable(rows) {
  const tbody = document.getElementById('summaryBusinessTableBody');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="muted">No hay negocios visibles con los filtros actuales.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map(row => {
    const marginClass = row.margen >= 0 ? 'positive' : 'negative';
    return `
      <tr>
        <td>${row.nombre}<div class="muted">${row.EventoID}</div></td>
        <td>${row.estado}</td>
        <td>${row.fechaAsignacion}</td>
        <td>${formatCurrency(row.ingresoProrrateado)}</td>
        <td>${formatCurrency(row.facturado)}</td>
        <td>${formatCurrency(row.gasto)}</td>
        <td class="${marginClass}">${formatCurrency(row.margen)}</td>
        <td class="${marginClass}">${(row.margenPct * 100).toFixed(1)}%</td>
      </tr>
    `;
  }).join('');
}

function renderTable(rows) {
  const tbody = document.getElementById('businessTableBody');
  tbody.innerHTML = rows.map(row => {
    const devClass = row.desviacion > 0 ? 'negative' : row.desviacion < 0 ? 'positive' : 'neutral';
    const marginClass = row.margen >= 0 ? 'positive' : 'negative';
    return `
      <tr>
        <td>${row.nombre}<div class="muted">Top gasto: ${row.topCategoria}</div></td>
        <td>${row.EventoID}</td>
        <td>${row.principalCliente}</td>
        <td>${row.area_negocio}</td>
        <td>${row.categoriaEvento}</td>
        <td>${row.estado}</td>
        <td>${formatCurrency(row.ingreso)}</td>
        <td>${formatCurrency(row.gasto)}</td>
        <td>${formatCurrency(row.presupuesto)}</td>
        <td class="${marginClass}">${formatCurrency(row.margen)}</td>
        <td class="${devClass}">${formatCurrency(row.desviacion)}</td>
      </tr>
    `;
  }).join('');
}

function renderDashboard() {
  const rows = state.filteredBusinessRows;
  document.getElementById('recordCount').textContent = `${formatNumber(rows.length)} negocios`;
  document.getElementById('dashboardTitle').textContent = rows.length === state.businessRows.length
    ? 'Cierre consolidado'
    : 'Cierre filtrado';

  renderSummaryCards(rows);
  renderSummaryBusinessTable(rows);
  renderBusinessChart(rows);
  renderCategoryChart(rows);
  renderStatusChart(rows);
  renderClientChart(rows);
  renderVarianceChart(rows);
    renderTable(rows);
  renderExpenseMatrix(state.filteredExpenseRows);
  renderExpenseTable(state.filteredExpenseRows);
}

function setActivePage(page) {
  state.activePage = page;
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.page === page);
  });
  document.querySelectorAll('.dashboard-page').forEach(section => {
    section.classList.toggle('is-active', section.id === `page-${page}`);
  });

  requestAnimationFrame(() => {
    Object.values(state.charts).forEach(chart => {
      if (chart) {
        chart.resize();
        chart.update('none');
      }
    });
  });
}

function bindEvents() {
  ['filterArea', 'filterCategoria', 'filterCliente', 'filterEstado'].forEach(id => {
    document.getElementById(id).addEventListener('change', applyFilters);
  });

  document.getElementById('searchInput').addEventListener('input', applyFilters);

  document.getElementById('resetFilters').addEventListener('click', () => {
    document.getElementById('filterArea').value = 'Todos';
    document.getElementById('filterCategoria').value = 'Todos';
    document.getElementById('filterCliente').value = 'Todos';
    document.getElementById('filterEstado').value = 'Todos';
    document.getElementById('searchInput').value = '';
    applyFilters();
  });

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => setActivePage(btn.dataset.page));
  });

  document.getElementById('fileInput').addEventListener('change', event => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = e => {
      try {
        const parsed = JSON.parse(e.target.result);
        document.getElementById('sourceLabel').textContent = `Fuente actual: ${file.name}`;
        initialize(parsed);
      } catch (error) {
        alert('El archivo no es un JSON válido.');
      }
    };
    reader.readAsText(file);
  });
}

function initialize(data) {
  state.raw = Array.isArray(data) ? data : [];
  state.businessRows = aggregateBusinesses(state.raw);
  fillSelect('filterArea', uniqueOptions(state.businessRows, 'area_negocio'));
  fillSelect('filterCategoria', uniqueOptions(state.businessRows, 'categoriaEvento'));
  fillSelect('filterCliente', uniqueOptions(state.businessRows, 'principalCliente'));
  fillSelect('filterEstado', uniqueOptions(state.businessRows, 'estado'));
  document.getElementById('filterArea').value = 'Todos';
  document.getElementById('filterCategoria').value = 'Todos';
  document.getElementById('filterCliente').value = 'Todos';
  document.getElementById('filterEstado').value = 'Todos';
  document.getElementById('searchInput').value = '';
  state.filteredBusinessRows = [...state.businessRows];
  state.filteredExpenseRows = normalizeExpenseRows(state.raw);
  renderDashboard();
}

async function bootstrap() {
  bindEvents();
  setActivePage('resumen');
  try {
    const response = await fetch('data.json');
    const data = await response.json();
    initialize(data);
  } catch (error) {
    document.getElementById('sourceLabel').textContent = 'No se pudo cargar data.json';
    console.error(error);
  }
}

bootstrap();

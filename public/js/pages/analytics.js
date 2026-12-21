// Раздел «Аналитика»: карточки с показателями, графики и таблица эффективности менеджеров.
import { api } from '../api.js';
import { icon, esc, formatMoney, formatNumber, avatar, loaderHtml, emptyHtml } from '../ui.js';

let salesChart = null;
let statusChart = null;

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function statCard({ label, value, sub, iconName, color }) {
  return `
    <div class="card stat-card">
      <div class="stat-top">
        <span class="stat-label">${esc(label)}</span>
        <span class="stat-icon c-${color}">${icon(iconName, 21)}</span>
      </div>
      <div class="stat-value">${value}</div>
      <div class="stat-sub">${sub}</div>
    </div>`;
}

export async function renderAnalytics(page) {
  page.innerHTML = loaderHtml('Считаем статистику...');
  const data = await api('/analytics');

  if (salesChart) { salesChart.destroy(); salesChart = null; }
  if (statusChart) { statusChart.destroy(); statusChart = null; }

  const managersRows = data.managers.map((m) => `
    <tr>
      <td>
        <div class="cell-user">
          ${avatar(m.name, m.id, 'avatar-sm')}
          <span class="cell-main">${esc(m.name)}</span>
        </div>
      </td>
      <td class="num hide-sm">${m.totalDeals} <span class="cell-sub" style="display:inline">(активных: ${m.activeDeals})</span></td>
      <td class="num">${m.wonDeals}</td>
      <td class="money hide-md">${formatMoney(m.wonSum)}</td>
      <td>
        <div class="progress-row">
          <div class="progress" style="flex:1"><span style="width:${m.conversion}%"></span></div>
          <b>${m.conversion}%</b>
        </div>
      </td>
      <td class="num hide-sm">${m.tasksDone} / ${m.tasksTotal}</td>
    </tr>`).join('');

  page.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Обзор продаж</h2>
        <p class="page-sub">Ключевые показатели компании в реальном времени</p>
      </div>
    </div>

    <div class="stats-grid">
      ${statCard({
        label: 'Клиенты', value: formatNumber(data.clientsCount), sub: 'Всего в базе системы',
        iconName: 'users', color: 'primary',
      })}
      ${statCard({
        label: 'Активные сделки', value: formatNumber(data.activeDealsCount),
        sub: 'На сумму ' + formatMoney(data.activeDealsSum),
        iconName: 'briefcase', color: 'info',
      })}
      ${statCard({
        label: 'Общая сумма сделок', value: formatMoney(data.totalDealsSum),
        sub: 'Всего сделок: ' + data.dealsCount,
        iconName: 'chart', color: 'purple',
      })}
      ${statCard({
        label: 'Успешные сделки', value: formatNumber(data.wonDealsCount),
        sub: 'На сумму ' + formatMoney(data.wonDealsSum) + ' · конверсия ' + data.conversion + '%',
        iconName: 'checkCircle', color: 'success',
      })}
    </div>

    <div class="charts-grid">
      <div class="card">
        <div class="card-head">
          <h3>Динамика продаж</h3>
          <span class="card-hint">Сумма успешно завершённых сделок по месяцам</span>
        </div>
        <div class="chart-box"><canvas id="sales-chart"></canvas></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Сделки по статусам</h3></div>
        <div class="chart-box" id="status-chart-box"><canvas id="status-chart"></canvas></div>
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="card-head">
        <h3>Эффективность менеджеров</h3>
        <span class="card-hint">Сделки, выручка, конверсия и выполнение задач</span>
      </div>
      <div class="card-body" style="padding:14px 0 6px">
        ${data.managers.length ? `
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Менеджер</th>
                <th class="hide-sm">Всего сделок</th>
                <th>Успешных</th>
                <th class="hide-md">Сумма продаж</th>
                <th>Конверсия</th>
                <th class="hide-sm">Задачи</th>
              </tr>
            </thead>
            <tbody>${managersRows}</tbody>
          </table>
        </div>` : emptyHtml({ iconName: 'users', title: 'Нет данных о менеджерах', text: 'Данные появятся, когда будут созданы сделки и задачи' })}
      </div>
    </div>`;

  drawCharts(data);
}

function drawCharts(data) {
  const Chart = window.Chart;
  if (!Chart) return;

  const textColor = cssVar('--text');
  const mutedColor = cssVar('--muted');
  const borderColor = cssVar('--border');
  const primary = cssVar('--primary');

  Chart.defaults.font.family = '"Segoe UI", "Inter", Roboto, Arial, sans-serif';
  Chart.defaults.color = mutedColor;

  // График динамики продаж
  const salesCanvas = document.getElementById('sales-chart');
  if (salesCanvas) {
    salesChart = new Chart(salesCanvas, {
      type: 'bar',
      data: {
        labels: data.monthlySales.map((m) => m.label),
        datasets: [{
          label: 'Сумма продаж',
          data: data.monthlySales.map((m) => m.sum),
          backgroundColor: primary,
          hoverBackgroundColor: cssVar('--primary-hover'),
          borderRadius: 8,
          maxBarThickness: 46,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#111827',
            padding: 10,
            cornerRadius: 8,
            displayColors: false,
            callbacks: {
              label: (ctx) => ' ' + formatMoney(ctx.parsed.y),
              afterLabel: (ctx) => ' Сделок: ' + data.monthlySales[ctx.dataIndex].count,
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: mutedColor }, border: { color: borderColor } },
          y: {
            beginAtZero: true,
            grid: { color: borderColor },
            border: { display: false },
            ticks: { color: mutedColor, callback: (value) => formatNumber(value) },
          },
        },
      },
    });
  }

  // Круговая диаграмма по статусам
  const statusCanvas = document.getElementById('status-chart');
  const statusBox = document.getElementById('status-chart-box');
  if (statusCanvas) {
    const active = data.statusCounts.filter((s) => s.count > 0);
    if (!active.length) {
      statusBox.innerHTML = emptyHtml({ iconName: 'briefcase', title: 'Сделок пока нет', text: 'Добавьте первую сделку, и здесь появится диаграмма' });
      return;
    }
    statusChart = new Chart(statusCanvas, {
      type: 'doughnut',
      data: {
        labels: active.map((s) => s.label),
        datasets: [{
          data: active.map((s) => s.count),
          backgroundColor: active.map((s) => s.color),
          borderWidth: 0,
          hoverOffset: 6,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, padding: 14, color: textColor },
          },
          tooltip: {
            backgroundColor: '#111827',
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => {
                const item = active[ctx.dataIndex];
                return ' ' + item.count + ' шт. · ' + formatMoney(item.sum);
              },
            },
          },
        },
      },
    });
  }
}

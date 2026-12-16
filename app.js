var rawPeriodRecords = [];
var categoryChartInstance = null;
var dailyChartInstance = null;

// 雙模式連線：優先使用標準 fetch（不被防追蹤瀏覽器阻擋），失敗時自動退回 JSONP
function callGasApi(paramsObj, onSuccess, onError) {
  var query = [];
  for (var k in paramsObj) {
    if (paramsObj.hasOwnProperty(k)) {
      query.push(encodeURIComponent(k) + '=' + encodeURIComponent(paramsObj[k]));
    }
  }
  var baseUrl = APP_CONFIG.GAS_API_URL + '?' + query.join('&');

  if (window.fetch) {
    fetch(baseUrl, { method: 'GET', redirect: 'follow' })
      .then(function(response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(function(res) {
        if (!res || !res.ok) {
          onError(new Error((res && res.error) ? res.error : '後端回傳錯誤'));
          return;
        }
        onSuccess(res);
      })
      .catch(function() {
        // 若 fetch 失敗，自動切換為 JSONP 備援模式
        callGasJsonp(paramsObj, onSuccess, onError);
      });
  } else {
    callGasJsonp(paramsObj, onSuccess, onError);
  }
}

function callGasJsonp(paramsObj, onSuccess, onError) {
  var cbName = 'gasCb_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
  var query = ['callback=' + encodeURIComponent(cbName)];
  for (var k in paramsObj) {
    if (paramsObj.hasOwnProperty(k)) {
      query.push(encodeURIComponent(k) + '=' + encodeURIComponent(paramsObj[k]));
    }
  }

  var script = document.createElement('script');
  var timeoutMs = (APP_CONFIG && APP_CONFIG.TIMEOUT_MS) ? APP_CONFIG.TIMEOUT_MS : 15000;
  var timer = setTimeout(function() {
    cleanup();
    onError(new Error('連線 Google Apps Script 逾時，請檢查網路或重新整理'));
  }, timeoutMs);

  function cleanup() {
    clearTimeout(timer);
    if (window[cbName]) delete window[cbName];
    if (script.parentNode) script.parentNode.removeChild(script);
  }

  window[cbName] = function(res) {
    cleanup();
    if (!res || !res.ok) {
      onError(new Error((res && res.error) ? res.error : '後端回傳錯誤'));
      return;
    }
    onSuccess(res);
  };

  script.onerror = function() {
    cleanup();
    onError(new Error('無法載入資料：瀏覽器可能封鎖了跨網域連線，或 GAS 部署權限未設為「所有人」'));
  };

  script.src = APP_CONFIG.GAS_API_URL + '?' + query.join('&');
  document.body.appendChild(script);
}

function el(tag, cls, text) {
  var node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function showError(msg) {
  var box = document.getElementById('errorBox');
  box.textContent = msg;
  box.classList.remove('d-none');
}

function clearError() {
  var box = document.getElementById('errorBox');
  box.textContent = '';
  box.classList.add('d-none');
}

function showLoader(msg) {
  if (msg) document.getElementById('loaderText').textContent = msg;
  document.getElementById('loader').style.display = 'flex';
}

function hideLoader() {
  document.getElementById('loader').style.display = 'none';
}

function bindEvents() {
  document.getElementById('periodSelect').addEventListener('change', function() {
    loadPeriodData(this.value);
  });
  document.getElementById('categoryQuickSelect').addEventListener('change', function() {
    document.getElementById('categoryFilter').value = this.value;
    applyFilters();
  });
  document.getElementById('categoryFilter').addEventListener('change', function() {
    document.getElementById('categoryQuickSelect').value = this.value;
    applyFilters();
  });
  document.getElementById('personFilter').addEventListener('change', applyFilters);
  document.getElementById('searchInput').addEventListener('keyup', applyFilters);
}

window.addEventListener('DOMContentLoaded', function() {
  if (typeof APP_CONFIG === 'undefined') {
    showError('找不到 config.js 設定檔，請確認檔案是否已上傳至同一目錄。');
    hideLoader();
    return;
  }

  if (APP_CONFIG.PAGE_TITLE) {
    document.title = APP_CONFIG.PAGE_TITLE;
    document.getElementById('pageTitle').textContent = '📊 ' + APP_CONFIG.PAGE_TITLE;
  }
  if (APP_CONFIG.SUB_TITLE) {
    document.getElementById('subTitle').textContent = APP_CONFIG.SUB_TITLE;
  }

  bindEvents();

  if (!APP_CONFIG.GAS_API_URL || APP_CONFIG.GAS_API_URL.indexOf('你的部署ID') !== -1) {
    showError('請先開啟 config.js，將 GAS_API_URL 替換為你的 Google Apps Script 部署網址。');
    hideLoader();
    return;
  }

  showLoader('正在讀取月份與年度分頁...');
  callGasApi({ action: 'months' }, function(res) {
    initPeriods(res.months);
  }, function(err) {
    showError(err.message);
    hideLoader();
  });
});

function initPeriods(months) {
  clearError();
  var sel = document.getElementById('periodSelect');
  sel.innerHTML = '';
  if (!months || months.length === 0) {
    showError('找不到 YYYY-MM 格式的月份分頁');
    hideLoader();
    return;
  }

  var optAll = el('option', '', '全部月份');
  optAll.value = 'ALL';
  sel.appendChild(optAll);

  var yearSet = {};
  for (var i = 0; i < months.length; i++) {
    var yr = months[i].slice(0, 4);
    if (/^\d{4}$/.test(yr)) yearSet[yr] = true;
  }
  var years = Object.keys(yearSet).sort().reverse();
  for (var y = 0; y < years.length; y++) {
    var optYear = el('option', '', '年度：' + years[y]);
    optYear.value = 'YEAR:' + years[y];
    sel.appendChild(optYear);
  }

  for (var m = 0; m < months.length; m++) {
    var optMonth = el('option', '', months[m]);
    optMonth.value = months[m];
    sel.appendChild(optMonth);
  }

  sel.value = months[0];
  loadPeriodData(months[0]);
}

function loadPeriodData(periodKey) {
  clearError();
  var sel = document.getElementById('periodSelect');
  var labelText = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : periodKey;
  showLoader('正在分析 ' + labelText + ' 資料...');

  callGasApi({ action: 'data', period: periodKey }, function(res) {
    rawPeriodRecords = (res.data && res.data.records) ? res.data.records : [];
    refreshCategoryDropdowns(rawPeriodRecords, 'ALL');
    refreshPersonDropdown(rawPeriodRecords, 'ALL');
    applyFilters();
    hideLoader();
  }, function(err) {
    showError(err.message);
    hideLoader();
  });
}

function refreshCategoryDropdowns(baseRecords, activeCategory) {
  var total = 0;
  var catMap = {};
  for (var i = 0; i < baseRecords.length; i++) {
    total += baseRecords[i].amount;
    catMap[baseRecords[i].category] = (catMap[baseRecords[i].category] || 0) + baseRecords[i].amount;
  }
  var catArr = [];
  for (var ck in catMap) {
    if (catMap.hasOwnProperty(ck)) catArr.push({ category: ck, amount: catMap[ck] });
  }
  catArr.sort(function(a, b) { return b.amount - a.amount; });

  var quickSel = document.getElementById('categoryQuickSelect');
  quickSel.innerHTML = '';
  var allOpt = el('option', '', '全部類別');
  allOpt.value = 'ALL';
  quickSel.appendChild(allOpt);

  var tableSel = document.getElementById('categoryFilter');
  tableSel.innerHTML = '';
  var tAllOpt = el('option', '', '全部分類');
  tAllOpt.value = 'ALL';
  tableSel.appendChild(tAllOpt);

  var hasActive = false;
  for (var j = 0; j < catArr.length; j++) {
    var item = catArr[j];
    var pct = total > 0 ? ((item.amount / total) * 100).toFixed(0) : '0';
    var opt = el('option', '', item.category + ' (' + pct + '% · $' + item.amount.toLocaleString() + ')');
    opt.value = item.category;
    quickSel.appendChild(opt);

    var tOpt = el('option', '', item.category);
    tOpt.value = item.category;
    tableSel.appendChild(tOpt);

    if (item.category === activeCategory) hasActive = true;
  }

  var finalCat = hasActive ? activeCategory : 'ALL';
  quickSel.value = finalCat;
  tableSel.value = finalCat;
  return finalCat;
}

function refreshPersonDropdown(kwRecords, activePerson) {
  var total = 0;
  var perMap = {};
  for (var i = 0; i < kwRecords.length; i++) {
    total += kwRecords[i].amount;
    perMap[kwRecords[i].person] = (perMap[kwRecords[i].person] || 0) + kwRecords[i].amount;
  }
  var perArr = [];
  for (var pk in perMap) {
    if (perMap.hasOwnProperty(pk)) perArr.push({ person: pk, amount: perMap[pk] });
  }
  perArr.sort(function(a, b) { return b.amount - a.amount; });

  var pSel = document.getElementById('personFilter');
  pSel.innerHTML = '';
  var allOpt = el('option', '', '全部人員');
  allOpt.value = 'ALL';
  pSel.appendChild(allOpt);

  var hasActive = false;
  for (var j = 0; j < perArr.length; j++) {
    var item = perArr[j];
    var pct = total > 0 ? ((item.amount / total) * 100).toFixed(0) : '0';
    var opt = el('option', '', item.person + ' (' + pct + '% · $' + item.amount.toLocaleString() + ')');
    opt.value = item.person;
    pSel.appendChild(opt);
    if (item.person === activePerson) hasActive = true;
  }

  var finalPer = hasActive ? activePerson : 'ALL';
  pSel.value = finalPer;
  return finalPer;
}

function applyFilters() {
  var pVal = document.getElementById('personFilter').value;
  var cVal = document.getElementById('categoryQuickSelect').value;
  var kw = document.getElementById('searchInput').value.toLowerCase().trim();

  var kwFiltered = [];
  for (var k = 0; k < rawPeriodRecords.length; k++) {
    var kr = rawPeriodRecords[k];
    var okK = (!kw || kr.item.toLowerCase().indexOf(kw) !== -1 || kr.category.toLowerCase().indexOf(kw) !== -1);
    if (okK) kwFiltered.push(kr);
  }

  pVal = refreshPersonDropdown(kwFiltered, pVal);

  var baseFiltered = [];
  for (var i = 0; i < kwFiltered.length; i++) {
    var r = kwFiltered[i];
    if (pVal === 'ALL' || r.person === pVal) baseFiltered.push(r);
  }

  cVal = refreshCategoryDropdowns(baseFiltered, cVal);

  var finalRecords = [];
  for (var j = 0; j < baseFiltered.length; j++) {
    var item = baseFiltered[j];
    if (cVal === 'ALL' || item.category === cVal) finalRecords.push(item);
  }

  updateDashboard(baseFiltered, finalRecords, cVal);
}

function updateDashboard(baseRecords, displayRecords, activeCategory) {
  var dispTotal = 0;
  for (var i = 0; i < displayRecords.length; i++) dispTotal += displayRecords[i].amount;

  var count = displayRecords.length;
  var avg = count > 0 ? Math.round(dispTotal / count) : 0;

  var catMap = {};
  for (var j = 0; j < baseRecords.length; j++) {
    catMap[baseRecords[j].category] = (catMap[baseRecords[j].category] || 0) + baseRecords[j].amount;
  }
  var catArr = [];
  for (var ck in catMap) {
    if (catMap.hasOwnProperty(ck)) catArr.push({ category: ck, amount: catMap[ck] });
  }
  catArr.sort(function(a, b) { return b.amount - a.amount; });

  var dateMap = {};
  for (var n = 0; n < displayRecords.length; n++) {
    var ds = displayRecords[n].date;
    var sd = ds.length >= 10 ? ds.slice(5) : ds;
    dateMap[sd] = (dateMap[sd] || 0) + displayRecords[n].amount;
  }
  var dLabels = Object.keys(dateMap).sort();
  var dVals = [];
  for (var dl = 0; dl < dLabels.length; dl++) dVals.push(dateMap[dLabels[dl]]);

  document.getElementById('kpiTotal').textContent = '$' + dispTotal.toLocaleString();
  document.getElementById('kpiCount').textContent = count + ' 筆';
  document.getElementById('kpiAvg').textContent = '$' + avg.toLocaleString();
  document.getElementById('kpiTopCat').textContent = catArr.length > 0 ? catArr[0].category : '-';

  var tbody = document.getElementById('recordsTableBody');
  tbody.innerHTML = '';
  if (displayRecords.length === 0) {
    var trEmpty = el('tr');
    var tdEmpty = el('td', 'text-center text-muted py-4', '無消費明細');
    tdEmpty.colSpan = 5;
    trEmpty.appendChild(tdEmpty);
    tbody.appendChild(trEmpty);
  } else {
    for (var ri = displayRecords.length - 1; ri >= 0; ri--) {
      var rec = displayRecords[ri];
      var tr = el('tr');
      tr.appendChild(el('td', 'small text-muted', rec.date));
      tr.appendChild(el('td', 'fw-medium', rec.item));
      var tdCat = el('td');
      tdCat.appendChild(el('span', 'category-pill', rec.category));
      tr.appendChild(tdCat);
      tr.appendChild(el('td', 'small text-secondary', rec.person));
      tr.appendChild(el('td', 'text-end fw-bold text-dark', '$' + rec.amount.toLocaleString()));
      tbody.appendChild(tr);
    }
  }

  renderCharts(catArr, dLabels, dVals, activeCategory);
}

function renderCharts(catArr, dLabels, dVals, activeCategory) {
  if (typeof Chart === 'undefined') return;
  var cLabels = [];
  var cVals = [];
  for (var i = 0; i < catArr.length; i++) {
    if (activeCategory === 'ALL' || catArr[i].category === activeCategory) {
      cLabels.push(catArr[i].category);
      cVals.push(catArr[i].amount);
    }
  }

  var ctxCat = document.getElementById('categoryChart').getContext('2d');
  if (categoryChartInstance) categoryChartInstance.destroy();
  categoryChartInstance = new Chart(ctxCat, {
    type: 'doughnut',
    data: {
      labels: cLabels,
      datasets: [{
        data: cVals,
        backgroundColor: APP_CONFIG.CHART_COLORS,
        borderWidth: 1
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'right', labels: { boxWidth: 12, font: { size: 11 } } }
      }
    }
  });

  var ctxDaily = document.getElementById('dailyChart').getContext('2d');
  if (dailyChartInstance) dailyChartInstance.destroy();
  dailyChartInstance = new Chart(ctxDaily, {
    type: 'bar',
    data: {
      labels: dLabels,
      datasets: [{
        label: '每日消費 (元)',
        data: dVals,
        backgroundColor: APP_CONFIG.BAR_COLOR || '#3b82f6',
        borderRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true } }
    }
  });
}

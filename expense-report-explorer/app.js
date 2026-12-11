(() => {
  const AVAILABLE_YEARS = [2026, 2025, 2024, 2023, 2022, 2021];
  const DEFAULT_YEAR = 2026;
  const DEFAULT_ENTITY = "GOVERNMENT";
  const PAGE_SIZE = 100;

  const COVERAGE_NOTES = {
    2021: {
      level: "warn",
      text: "2021 coverage note: One monthly report is missing from the underlying source set; totals reflect available staged months only."
    },
    2026: {
      level: "info",
      text: "2026 coverage note: Partial year-to-date data reflecting staged monthly reports through the latest available month."
    }
  };

  const SORT_FIELDS = [
    { value: "check_date", label: "Check Date" },
    { value: "paid_to", label: "Paid To" },
    { value: "department", label: "Department" },
    { value: "fund_label", label: "Fund" },
    { value: "description", label: "Description" },
    { value: "item_amount", label: "Amount" },
    { value: "month_key", label: "Month" }
  ];

  const state = {
    year: DEFAULT_YEAR,
    rows: [],
    filteredRows: [],
    page: 1,
    cache: new Map()
  };

  const els = {
    yearSelect: document.getElementById("year-select"),
    bundleYears: document.getElementById("bundle-years"),
    coverageBanner: document.getElementById("coverage-banner"),
    coverageMessage: document.getElementById("coverage-message"),
    entityFilter: document.getElementById("entity-filter"),
    payeeSearch: document.getElementById("payee-search"),
    monthFilter: document.getElementById("month-filter"),
    departmentFilter: document.getElementById("department-filter"),
    fundFilter: document.getElementById("fund-filter"),
    descFilter: document.getElementById("desc-filter"),
    minAmount: document.getElementById("min-amount"),
    maxAmount: document.getElementById("max-amount"),
    voidFilter: document.getElementById("void-filter"),
    resetFiltersBtn: document.getElementById("reset-filters-btn"),
    sortPrimary: document.getElementById("sort-primary"),
    sortPrimaryDir: document.getElementById("sort-primary-dir"),
    sortSecondary: document.getElementById("sort-secondary"),
    sortSecondaryDir: document.getElementById("sort-secondary-dir"),
    sortTertiary: document.getElementById("sort-tertiary"),
    sortTertiaryDir: document.getElementById("sort-tertiary-dir"),
    subtotalGroupBy: document.getElementById("subtotal-group-by"),
    subtotalSortBy: document.getElementById("subtotal-sort-by"),
    subtotalSortDir: document.getElementById("subtotal-sort-dir"),
    subtotalGroupHeader: document.getElementById("subtotal-group-header"),
    subtotalTbody: document.getElementById("subtotal-tbody"),
    subtotalTfoot: document.getElementById("subtotal-tfoot"),
    kpiCount: document.getElementById("kpi-count"),
    kpiTotal: document.getElementById("kpi-total"),
    kpiVoidCount: document.getElementById("kpi-void-count"),
    kpiNegativeCount: document.getElementById("kpi-negative-count"),
    statusMessage: document.getElementById("status-message"),
    expensesTbody: document.getElementById("expenses-tbody"),
    prevPageBtn: document.getElementById("prev-page-btn"),
    nextPageBtn: document.getElementById("next-page-btn"),
    pageIndicator: document.getElementById("page-indicator"),
    prevPageBottomBtn: document.getElementById("prev-page-bottom-btn"),
    nextPageBottomBtn: document.getElementById("next-page-bottom-btn"),
    pageIndicatorBottom: document.getElementById("page-indicator-bottom"),
    downloadActiveCsvBtn: document.getElementById("download-active-csv-btn"),
    downloadActiveZipBtn: document.getElementById("download-active-zip-btn"),
    downloadBundleZipBtn: document.getElementById("download-bundle-zip-btn"),
    printReportBtn: document.getElementById("print-report-btn")
  };

  function formatCurrency(val) {
    const num = Number(val) || 0;
    return num.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatInteger(val) {
    return (Number(val) || 0).toLocaleString("en-US");
  }

  function csvPathForYear(yr) {
    return `data/${yr}_muncie_expenses.csv`;
  }

  function zipPathForYear(yr) {
    return `data/${yr}_muncie_expenses.zip`;
  }

  function updateCoverageBanner(yr, rowCount) {
    const note = COVERAGE_NOTES[yr];
    els.coverageBanner.className = "banner";
    if (note) {
      els.coverageBanner.classList.add(note.level === "warn" ? "banner-warn" : "banner-info");
      els.coverageMessage.textContent = `${note.text} (${formatInteger(rowCount)} staged rows in ${yr}.)`;
    } else {
      els.coverageBanner.classList.add("banner-info");
      els.coverageMessage.textContent = `Showing staged City of Muncie expense records for fiscal year ${yr} (${formatInteger(rowCount)} rows).`;
    }
  }

  function populateSortDropdowns() {
    const selects = [
      { el: els.sortPrimary, defaultVal: "check_date" },
      { el: els.sortSecondary, defaultVal: "department" },
      { el: els.sortTertiary, defaultVal: "paid_to" }
    ];

    selects.forEach(({ el, defaultVal }) => {
      el.innerHTML = "";
      SORT_FIELDS.forEach((f) => {
        const opt = document.createElement("option");
        opt.value = f.value;
        opt.textContent = f.label;
        if (f.value === defaultVal) opt.selected = true;
        el.appendChild(opt);
      });
    });
  }

  function populateYearControls() {
    els.yearSelect.innerHTML = "";
    els.bundleYears.innerHTML = "";

    AVAILABLE_YEARS.forEach((yr) => {
      const opt = document.createElement("option");
      opt.value = String(yr);
      opt.textContent = String(yr);
      if (yr === DEFAULT_YEAR) opt.selected = true;
      els.yearSelect.appendChild(opt);

      const bundleOpt = document.createElement("option");
      bundleOpt.value = String(yr);
      bundleOpt.textContent = String(yr);
      if (yr === DEFAULT_YEAR) bundleOpt.selected = true;
      els.bundleYears.appendChild(bundleOpt);
    });
  }

  function normalizeRow(raw) {
    const amountNum = Number.parseFloat(String(raw.item_amount ?? "").replace(/[,$]/g, ""));
    const itemAmount = Number.isFinite(amountNum) ? amountNum : 0;
    const paidTo = String(raw.paid_to ?? "").trim().toUpperCase();
    const department = String(raw.department ?? "").trim() || "(Unspecified Department)";
    const fundName = String(raw.fund_name ?? "").trim();
    const fundCode = String(raw.unit_fund_code ?? raw.fund_code ?? "").trim();
    const fundLabel = fundName
      ? (fundCode && !fundName.includes(fundCode) ? `${fundName} (${fundCode})` : fundName)
      : (fundCode ? `UNLISTED FUND (${fundCode})` : "(Unspecified Fund)");

    const description = String(raw.gl_acct_desc ?? "").trim() || "(Unspecified Description)";
    const entRaw = String(raw.ent_name ?? "").trim().toUpperCase();
    const entName = entRaw === "WASTEWATER" ? "WASTEWATER" : "GOVERNMENT";

    const checkDate = String(raw.check_date ?? "").trim();
    const sourceMonth = String(raw.source_month ?? "").trim();
    let monthKey = sourceMonth;
    if (!monthKey && /^\d{4}-\d{2}/.test(checkDate)) {
      monthKey = checkDate.slice(0, 7).replace("-", "_");
    } else if (!monthKey && /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.test(checkDate)) {
      const m = checkDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      monthKey = `${m[3]}_${String(m[1]).padStart(2, "0")}`;
    }

    const voidRaw = String(raw.void ?? "").trim().toLowerCase();
    const isVoid = voidRaw !== "" && voidRaw !== "false" && voidRaw !== "0" && voidRaw !== "no" && voidRaw !== "n";

    return {
      check_date: checkDate,
      paid_to: paidTo,
      department,
      fund_label: fundLabel,
      description,
      ent_name: entName,
      void_label: isVoid ? (String(raw.void ?? "VOID").trim() || "VOID") : "",
      is_void: isVoid,
      item_amount: itemAmount,
      month_key: monthKey || "Unknown"
    };
  }

  function loadYearCsv(yr) {
    if (state.cache.has(yr)) {
      return Promise.resolve(state.cache.get(yr));
    }

    return new Promise((resolve, reject) => {
      Papa.parse(csvPathForYear(yr), {
        download: true,
        header: true,
        skipEmptyLines: "greedy",
        complete: (results) => {
          if (results.errors && results.errors.length > 0 && (!results.data || results.data.length === 0)) {
            reject(new Error(results.errors[0].message || `Failed to parse ${csvPathForYear(yr)}`));
            return;
          }
          const normalized = (results.data || []).map(normalizeRow);
          state.cache.set(yr, normalized);
          resolve(normalized);
        },
        error: (err) => reject(err)
      });
    });
  }

  function populateFilterDropdowns(rows) {
    const months = Array.from(new Set(rows.map((r) => r.month_key).filter(Boolean))).sort();
    const departments = Array.from(new Set(rows.map((r) => r.department).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );
    const funds = Array.from(new Set(rows.map((r) => r.fund_label).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );
    const descriptions = Array.from(new Set(rows.map((r) => r.description).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );

    const prevMonth = els.monthFilter.value;
    const prevDept = els.departmentFilter.value;
    const prevFund = els.fundFilter.value;
    const prevDesc = els.descFilter.value;

    els.monthFilter.innerHTML = `<option value="">All months (${months.length})</option>`;
    months.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      if (m === prevMonth) opt.selected = true;
      els.monthFilter.appendChild(opt);
    });

    els.departmentFilter.innerHTML = `<option value="">All departments (${departments.length})</option>`;
    departments.forEach((d) => {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      if (d === prevDept) opt.selected = true;
      els.departmentFilter.appendChild(opt);
    });

    els.fundFilter.innerHTML = `<option value="">All funds (${funds.length})</option>`;
    funds.forEach((f) => {
      const opt = document.createElement("option");
      opt.value = f;
      opt.textContent = f;
      if (f === prevFund) opt.selected = true;
      els.fundFilter.appendChild(opt);
    });

    els.descFilter.innerHTML = `<option value="">All descriptions (${descriptions.length})</option>`;
    descriptions.forEach((desc) => {
      const opt = document.createElement("option");
      opt.value = desc;
      opt.textContent = desc;
      if (desc === prevDesc) opt.selected = true;
      els.descFilter.appendChild(opt);
    });
  }

  function compareValues(a, b, field, dir) {
    const mult = dir === "desc" ? -1 : 1;
    if (field === "item_amount") {
      return ((Number(a.item_amount) || 0) - (Number(b.item_amount) || 0)) * mult;
    }
    const av = String(a[field] ?? "");
    const bv = String(b[field] ?? "");
    return av.localeCompare(bv, undefined, { numeric: true, sensitivity: "base" }) * mult;
  }

  function applyFiltersAndSort() {
    const entityVal = els.entityFilter.value;
    const payeeQuery = els.payeeSearch.value.trim().toUpperCase();
    const monthVal = els.monthFilter.value;
    const deptVal = els.departmentFilter.value;
    const fundVal = els.fundFilter.value;
    const descVal = els.descFilter.value;
    const minVal = els.minAmount.value !== "" ? Number.parseFloat(els.minAmount.value) : null;
    const maxVal = els.maxAmount.value !== "" ? Number.parseFloat(els.maxAmount.value) : null;
    const voidVal = els.voidFilter.value;

    const filtered = state.rows.filter((r) => {
      if (entityVal && entityVal !== "ALL" && r.ent_name !== entityVal) return false;
      if (payeeQuery && !r.paid_to.includes(payeeQuery)) return false;
      if (monthVal && r.month_key !== monthVal) return false;
      if (deptVal && r.department !== deptVal) return false;
      if (fundVal && r.fund_label !== fundVal) return false;
      if (descVal && r.description !== descVal) return false;
      if (minVal !== null && Number.isFinite(minVal) && r.item_amount < minVal) return false;
      if (maxVal !== null && Number.isFinite(maxVal) && r.item_amount > maxVal) return false;
      if (voidVal === "non_void" && r.is_void) return false;
      if (voidVal === "void_only" && !r.is_void) return false;
      return true;
    });

    const sorts = [
      { field: els.sortPrimary.value, dir: els.sortPrimaryDir.value },
      { field: els.sortSecondary.value, dir: els.sortSecondaryDir.value },
      { field: els.sortTertiary.value, dir: els.sortTertiaryDir.value }
    ];

    filtered.sort((a, b) => {
      for (const s of sorts) {
        const cmp = compareValues(a, b, s.field, s.dir);
        if (cmp !== 0) return cmp;
      }
      return 0;
    });

    state.filteredRows = filtered;
    state.page = 1;
    renderAll();
  }

  function renderKpis() {
    const rows = state.filteredRows;
    let total = 0;
    let voidCount = 0;
    let negCount = 0;

    for (const r of rows) {
      total += r.item_amount;
      if (r.is_void) voidCount += 1;
      if (r.item_amount < 0) negCount += 1;
    }

    els.kpiCount.textContent = formatInteger(rows.length);
    els.kpiTotal.textContent = formatCurrency(total);
    els.kpiVoidCount.textContent = formatInteger(voidCount);
    els.kpiNegativeCount.textContent = formatInteger(negCount);
  }

  function renderSubtotals() {
    const groupField = els.subtotalGroupBy.value;
    const headerMap = {
      department: "Department",
      fund_label: "Fund (Name & Code)",
      description: "Description",
      month_key: "Month",
      paid_to: "Paid To"
    };
    els.subtotalGroupHeader.textContent = headerMap[groupField] || "Group";

    const groups = new Map();
    let grandTotal = 0;

    for (const r of state.filteredRows) {
      const key = String(r[groupField] ?? "(Unspecified)");
      grandTotal += r.item_amount;
      const cur = groups.get(key) || { key, count: 0, sum: 0 };
      cur.count += 1;
      cur.sum += r.item_amount;
      groups.set(key, cur);
    }

    const sortField = els.subtotalSortBy ? els.subtotalSortBy.value : "sum";
    const sortDir = els.subtotalSortDir ? els.subtotalSortDir.value : "desc";
    const mult = sortDir === "asc" ? 1 : -1;

    const sortedGroups = Array.from(groups.values()).sort((a, b) => {
      let cmp = 0;
      if (sortField === "count") {
        cmp = a.count - b.count;
      } else if (sortField === "key") {
        cmp = a.key.localeCompare(b.key, undefined, { numeric: true, sensitivity: "base" });
      } else {
        cmp = a.sum - b.sum;
      }

      if (cmp !== 0) return cmp * mult;
      return a.key.localeCompare(b.key, undefined, { numeric: true, sensitivity: "base" });
    });

    els.subtotalTbody.innerHTML = "";

    if (sortedGroups.length === 0) {
      els.subtotalTbody.innerHTML = `<tr><td colspan="4">No matching records for current filters.</td></tr>`;
      els.subtotalTfoot.innerHTML = "";
      return;
    }

    for (const g of sortedGroups) {
      const sharePct = grandTotal !== 0 ? ((g.sum / grandTotal) * 100).toFixed(1) + "%" : "—";
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(g.key)}</td>
        <td class="num">${formatInteger(g.count)}</td>
        <td class="num ${g.sum < 0 ? "negative-amount" : ""}">${formatCurrency(g.sum)}</td>
        <td class="num">${sharePct}</td>
      `;
      els.subtotalTbody.appendChild(tr);
    }

    els.subtotalTfoot.innerHTML = `
      <tr>
        <td>Grand Total</td>
        <td class="num">${formatInteger(state.filteredRows.length)}</td>
        <td class="num ${grandTotal < 0 ? "negative-amount" : ""}">${formatCurrency(grandTotal)}</td>
        <td class="num">100.0%</td>
      </tr>
    `;
  }

  function renderTablePage() {
    const totalRows = state.filteredRows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
    state.page = Math.min(Math.max(1, state.page), totalPages);

    const startIdx = (state.page - 1) * PAGE_SIZE;
    const pageRows = state.filteredRows.slice(startIdx, startIdx + PAGE_SIZE);

    const indicatorText = `Page ${state.page} of ${totalPages}`;
    els.pageIndicator.textContent = indicatorText;
    els.pageIndicatorBottom.textContent = indicatorText;

    const isFirstPage = state.page <= 1;
    const isLastPage = state.page >= totalPages;
    els.prevPageBtn.disabled = isFirstPage;
    els.prevPageBottomBtn.disabled = isFirstPage;
    els.nextPageBtn.disabled = isLastPage;
    els.nextPageBottomBtn.disabled = isLastPage;

    els.statusMessage.textContent = totalRows === 0
      ? "0 matching rows."
      : `Showing ${formatInteger(startIdx + 1)}–${formatInteger(startIdx + pageRows.length)} of ${formatInteger(totalRows)} matching rows (Year ${state.year}).`;

    els.expensesTbody.innerHTML = "";
    if (pageRows.length === 0) {
      els.expensesTbody.innerHTML = `<tr><td colspan="7">No expense rows match your current filter criteria.</td></tr>`;
      return;
    }

    const frag = document.createDocumentFragment();
    for (const r of pageRows) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(r.check_date)}</td>
        <td>${escapeHtml(r.paid_to)}</td>
        <td>${escapeHtml(r.department)}</td>
        <td>${escapeHtml(r.fund_label)}</td>
        <td>${escapeHtml(r.description)}</td>
        <td>${r.is_void ? `<span class="void-badge">${escapeHtml(r.void_label)}</span>` : ""}</td>
        <td class="num ${r.item_amount < 0 ? "negative-amount" : ""}">${formatCurrency(r.item_amount)}</td>
      `;
      frag.appendChild(tr);
    }
    els.expensesTbody.appendChild(frag);
  }

  function goToPage(nextPage, scrollToTable = false) {
    state.page = nextPage;
    renderTablePage();
    if (scrollToTable) {
      els.expensesTbody.closest("section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderAll() {
    renderKpis();
    renderSubtotals();
    renderTablePage();
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function triggerDownloadUrl(url, filename) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function handleBundleDownload() {
    const selected = Array.from(els.bundleYears.selectedOptions).map((o) => o.value);
    if (selected.length === 0) {
      alert("Select at least one year in 'Bundle Years (ZIP)' first.");
      return;
    }

    if (typeof JSZip === "undefined") {
      alert("JSZip did not load; use the individual Year ZIP buttons instead.");
      return;
    }

    const zip = new JSZip();
    for (const yr of selected) {
      const resp = await fetch(csvPathForYear(yr));
      if (!resp.ok) {
        throw new Error(`Could not fetch ${csvPathForYear(yr)} (${resp.status})`);
      }
      const text = await resp.text();
      zip.file(`${yr}_muncie_expenses.csv`, text);
    }

    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    triggerDownloadUrl(url, `muncie_expenses_${selected.join("-")}.zip`);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function selectYear(yr) {
    state.year = Number(yr);
    els.statusMessage.textContent = `Loading ${state.year} expense data…`;
    els.coverageBanner.className = "banner banner-info";
    els.coverageMessage.textContent = `Loading ${state.year} staged dataset…`;

    try {
      const rows = await loadYearCsv(state.year);
      state.rows = rows;
      updateCoverageBanner(state.year, rows.length);
      populateFilterDropdowns(rows);
      applyFiltersAndSort();
    } catch (err) {
      els.coverageBanner.className = "banner banner-error";
      els.coverageMessage.textContent = `Unable to load ${csvPathForYear(state.year)}: ${err.message}`;
      state.rows = [];
      state.filteredRows = [];
      renderAll();
    }
  }

  function resetFilters() {
    els.entityFilter.value = DEFAULT_ENTITY;
    els.payeeSearch.value = "";
    els.monthFilter.value = "";
    els.departmentFilter.value = "";
    els.fundFilter.value = "";
    els.descFilter.value = "";
    els.minAmount.value = "";
    els.maxAmount.value = "";
    els.voidFilter.value = "all";
    applyFiltersAndSort();
  }

  function bindEvents() {
    els.yearSelect.addEventListener("change", (e) => selectYear(e.target.value));

    [
      els.entityFilter,
      els.payeeSearch,
      els.monthFilter,
      els.departmentFilter,
      els.fundFilter,
      els.descFilter,
      els.minAmount,
      els.maxAmount,
      els.voidFilter
    ].forEach((el) => {
      el.addEventListener("input", applyFiltersAndSort);
      el.addEventListener("change", applyFiltersAndSort);
    });

    [
      els.sortPrimary,
      els.sortPrimaryDir,
      els.sortSecondary,
      els.sortSecondaryDir,
      els.sortTertiary,
      els.sortTertiaryDir
    ].forEach((el) => el.addEventListener("change", applyFiltersAndSort));

    els.subtotalGroupBy.addEventListener("change", renderSubtotals);
    els.subtotalSortBy.addEventListener("change", renderSubtotals);
    els.subtotalSortDir.addEventListener("change", renderSubtotals);
    els.resetFiltersBtn.addEventListener("click", resetFilters);

    els.prevPageBtn.addEventListener("click", () => goToPage(state.page - 1, false));
    els.nextPageBtn.addEventListener("click", () => goToPage(state.page + 1, false));
    els.prevPageBottomBtn.addEventListener("click", () => goToPage(state.page - 1, true));
    els.nextPageBottomBtn.addEventListener("click", () => goToPage(state.page + 1, true));

    els.downloadActiveCsvBtn.addEventListener("click", () => {
      triggerDownloadUrl(csvPathForYear(state.year), `${state.year}_muncie_expenses.csv`);
    });

    els.downloadActiveZipBtn.addEventListener("click", () => {
      triggerDownloadUrl(zipPathForYear(state.year), `${state.year}_muncie_expenses.zip`);
    });

    els.downloadBundleZipBtn.addEventListener("click", async () => {
      try {
        await handleBundleDownload();
      } catch (err) {
        alert(`Bundle download failed: ${err.message}`);
      }
    });

    els.printReportBtn.addEventListener("click", () => window.print());
  }

  populateYearControls();
  populateSortDropdowns();
  bindEvents();
  selectYear(DEFAULT_YEAR);
})();
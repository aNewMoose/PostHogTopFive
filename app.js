const state = {
    data: null,
    selectedEngineerId: null,
    activeView: "dashboard",
};

const elements = {
    loading: document.querySelector("#loading-state"),
    error: document.querySelector("#error-state"),
    ranking: document.querySelector("#engineer-ranking"),
    detail: document.querySelector("#engineer-detail"),
    evidenceRows: document.querySelector("#evidence-rows"),
    emptyEvidence: document.querySelector("#empty-evidence"),
    search: document.querySelector("#evidence-search"),
    productFilter: document.querySelector("#product-filter"),
    kpiFilter: document.querySelector("#kpi-filter"),
    resultCount: document.querySelector("#result-count"),
};

function textElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
}

function formatDate(value) {
    if (!value) return "Pending";
    return new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric" }).format(
        new Date(`${value}T00:00:00Z`),
    );
}

function getInitiatives(engineerId) {
    return state.data.initiatives
        .filter((initiative) => initiative.engineerId === engineerId)
        .sort((a, b) => b.score - a.score);
}

function switchView(view) {
    state.activeView = view;
    document.querySelectorAll("[data-view-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.viewPanel !== view;
    });
    document.querySelectorAll("[data-view]").forEach((tab) => {
        const selected = tab.dataset.view === view;
        tab.classList.toggle("is-active", selected);
        tab.setAttribute("aria-current", selected ? "page" : "false");
    });
    window.history.replaceState(null, "", `#${view}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderMetadata() {
    const { snapshot } = state.data;
    const dateRange = `${formatDate(snapshot.from)}–${formatDate(snapshot.through)}`;
    const coverage = snapshot.totalCommits === null
        ? "Coverage pending"
        : `${snapshot.totalCommits.toLocaleString()} commits accounted for`;

    document.querySelector("#dataset-status").textContent = snapshot.status;
    document.querySelector("#coverage-summary").textContent = coverage;
    document.querySelector("#snapshot-summary").textContent = dateRange;
    document.querySelector("#footer-snapshot").textContent = `${dateRange} · ${snapshot.headSha}`;
    document.querySelector("#rubric-version").textContent = state.data.methodology.rubricVersion;
}

function renderRanking() {
    elements.ranking.replaceChildren();

    state.data.engineers
        .slice()
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 5)
        .forEach((engineer) => {
            const item = document.createElement("li");
            const button = document.createElement("button");
            button.type = "button";
            button.className = "rank-button";
            button.classList.toggle("is-selected", engineer.id === state.selectedEngineerId);
            button.setAttribute("aria-pressed", engineer.id === state.selectedEngineerId ? "true" : "false");

            button.append(textElement("span", "rank-number", String(engineer.rank).padStart(2, "0")));

            const identity = document.createElement("span");
            identity.append(
                textElement("span", "engineer-name", engineer.name),
                textElement("span", "engineer-area", engineer.primaryArea),
            );
            button.append(identity);
            button.append(textElement("span", "impact-thesis", engineer.impactThesis));

            const score = document.createElement("span");
            score.className = "score-block";
            score.append(
                textElement("span", "score-number", String(engineer.score)),
                textElement("span", "score-label", "impact"),
            );
            button.append(score);

            button.addEventListener("click", () => {
                state.selectedEngineerId = engineer.id;
                renderRanking();
                renderEngineerDetail();
            });

            item.append(button);
            elements.ranking.append(item);
        });
}

function renderEngineerDetail() {
    const engineer = state.data.engineers.find((candidate) => candidate.id === state.selectedEngineerId);
    if (!engineer) return;

    const initiatives = getInitiatives(engineer.id);
    const strongest = initiatives[0];
    elements.detail.replaceChildren();

    const topLine = document.createElement("div");
    topLine.className = "detail-topline";
    topLine.append(
        textElement("span", "rank-chip", `Rank ${engineer.rank} · ${engineer.confidence} confidence`),
        textElement("span", "detail-score", String(engineer.score)),
    );

    elements.detail.append(
        topLine,
        textElement("h2", "", engineer.name),
        textElement("p", "detail-thesis", engineer.impactThesis),
    );

    const kpi = document.createElement("div");
    kpi.className = "kpi-card";
    kpi.append(
        textElement("span", "", "Primary KPI hypothesis"),
        textElement("strong", "", engineer.primaryKpi),
    );
    elements.detail.append(kpi);

    if (strongest) {
        const preview = document.createElement("div");
        preview.className = "initiative-preview";
        preview.append(
            textElement("span", "", "Strongest initiative"),
            textElement("strong", "", strongest.title),
            textElement("p", "", strongest.rationale),
        );
        elements.detail.append(preview);
    }

    const actions = document.createElement("div");
    actions.className = "detail-actions";
    const evidenceButton = textElement("button", "", "View all evidence");
    evidenceButton.type = "button";
    evidenceButton.addEventListener("click", () => {
        elements.search.value = engineer.name;
        renderEvidence();
        switchView("data");
    });
    const methodButton = textElement("button", "", "Scoring method");
    methodButton.type = "button";
    methodButton.addEventListener("click", () => switchView("methodology"));
    actions.append(evidenceButton, methodButton);
    elements.detail.append(actions);
}

function populateFilters() {
    const products = [...new Set(state.data.initiatives.map((item) => item.productArea))].sort();
    const kpis = [...new Set(state.data.initiatives.map((item) => item.kpiHypothesis))].sort();

    for (const product of products) {
        const option = document.createElement("option");
        option.value = product;
        option.textContent = product;
        elements.productFilter.append(option);
    }
    for (const kpi of kpis) {
        const option = document.createElement("option");
        option.value = kpi;
        option.textContent = kpi;
        elements.kpiFilter.append(option);
    }
}

function filteredInitiatives() {
    const query = elements.search.value.trim().toLowerCase();
    const product = elements.productFilter.value;
    const kpi = elements.kpiFilter.value;

    return state.data.initiatives
        .filter((initiative) => {
            const engineer = state.data.engineers.find((candidate) => candidate.id === initiative.engineerId);
            const searchable = [engineer?.name, initiative.title, initiative.rationale, initiative.productArea]
                .join(" ")
                .toLowerCase();
            return (!query || searchable.includes(query))
                && (!product || initiative.productArea === product)
                && (!kpi || initiative.kpiHypothesis === kpi);
        })
        .sort((a, b) => b.score - a.score);
}

function renderEvidence() {
    const initiatives = filteredInitiatives();
    elements.evidenceRows.replaceChildren();
    elements.emptyEvidence.hidden = initiatives.length > 0;
    elements.resultCount.textContent = `${initiatives.length} initiative${initiatives.length === 1 ? "" : "s"}`;

    initiatives.forEach((initiative) => {
        const engineer = state.data.engineers.find((candidate) => candidate.id === initiative.engineerId);
        const row = document.createElement("tr");

        const identity = document.createElement("td");
        identity.className = "initiative-cell";
        identity.append(
            textElement("strong", "", initiative.title),
            textElement("span", "", engineer?.name ?? "Unknown engineer"),
        );
        row.append(identity);
        row.append(textElement("td", "", initiative.productArea));

        const kpi = document.createElement("td");
        kpi.append(textElement("strong", "", initiative.kpiHypothesis), document.createElement("br"));
        kpi.append(document.createTextNode(initiative.causalChain));
        row.append(kpi);

        const rubric = initiative.rubric;
        row.append(textElement("td", "", `K${rubric.kpi} · R${rubric.reach} · D${rubric.durability} · C${rubric.complexity} · O${rubric.operationalRisk}`));
        row.append(textElement("td", "number-cell", String(initiative.score)));

        const confidenceCell = document.createElement("td");
        confidenceCell.append(textElement("span", `confidence confidence--${initiative.confidence.toLowerCase()}`, initiative.confidence));
        row.append(confidenceCell);

        const evidence = document.createElement("td");
        if (initiative.evidenceUrl) {
            const link = textElement("a", "table-link", initiative.evidenceLabel);
            link.href = initiative.evidenceUrl;
            link.target = "_blank";
            link.rel = "noreferrer";
            evidence.append(link);
        } else {
            evidence.append(textElement("span", "table-link table-link--disabled", "Pending analysis"));
        }
        row.append(evidence);

        elements.evidenceRows.append(row);
    });
}

function downloadCsv() {
    const fields = ["engineer", "initiative", "product", "kpi_hypothesis", "score", "confidence", "rationale", "evidence_url"];
    const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const rows = filteredInitiatives().map((initiative) => {
        const engineer = state.data.engineers.find((candidate) => candidate.id === initiative.engineerId);
        return [
            engineer?.name,
            initiative.title,
            initiative.productArea,
            initiative.kpiHypothesis,
            initiative.score,
            initiative.confidence,
            initiative.rationale,
            initiative.evidenceUrl,
        ].map(escape).join(",");
    });
    const blob = new Blob([[fields.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "posthog-impact-evidence.csv";
    link.click();
    URL.revokeObjectURL(url);
}

function attachListeners() {
    document.querySelectorAll("[data-view]").forEach((tab) => {
        tab.addEventListener("click", () => switchView(tab.dataset.view));
    });
    document.querySelectorAll("[data-switch-view]").forEach((button) => {
        button.addEventListener("click", () => switchView(button.dataset.switchView));
    });
    [elements.search, elements.productFilter, elements.kpiFilter].forEach((control) => {
        control.addEventListener("input", renderEvidence);
        control.addEventListener("change", renderEvidence);
    });
    document.querySelector("#download-csv").addEventListener("click", downloadCsv);
}

async function initialize() {
    try {
        const response = await fetch("data/dashboard.json");
        if (!response.ok) throw new Error(`Data request failed with status ${response.status}`);
        state.data = await response.json();
        state.selectedEngineerId = state.data.engineers[0]?.id ?? null;

        renderMetadata();
        renderRanking();
        renderEngineerDetail();
        populateFilters();
        renderEvidence();
        attachListeners();

        elements.loading.hidden = true;
        const requestedView = window.location.hash.slice(1);
        switchView(["dashboard", "data", "methodology"].includes(requestedView) ? requestedView : "dashboard");
    } catch (error) {
        elements.loading.hidden = true;
        elements.error.hidden = false;
        elements.error.textContent = `The dashboard data could not be loaded. Run this site through a local web server or verify data/dashboard.json. ${error.message}`;
    }
}

initialize();


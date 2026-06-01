/* ═══════════════════════════════════════════════════════════
   FitTarget AI — Frontend Application
   ═══════════════════════════════════════════════════════════ */

(() => {
    'use strict';

    // ── Chart instances (so we can destroy before re-render) ──
    let adherenceChart = null;
    let comparisonChart = null;
    let cohortChart = null;

    // ── DOM refs ──────────────────────────────────────────────
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    const dom = {
        form:           $('#user-form'),
        btnRecommend:   $('#btn-recommend'),
        btnSimulate:    $('#btn-simulate'),
        loadingOverlay: $('#loading-overlay'),
        toastContainer: $('#toast-container'),
        resultsSection: $('#results'),
        analyticsSection: $('#analytics'),
        heroCanvas:     $('#hero-particles'),
        heroShapes:     $('#hero-shapes'),

        // Sliders
        exerciseFreq:   $('#exercise-freq'),
        availableHours: $('#available-hours'),
        completionRate: $('#completion-rate'),

        // Slider value labels
        exerciseFreqVal:   $('#exercise-freq-val'),
        availableHoursVal: $('#available-hours-val'),
        completionRateVal: $('#completion-rate-val'),

        // Stat counters
        statGoal:        $('#stat-goal'),
        statAdherence:   $('#stat-adherence'),
        statImprovement: $('#stat-improvement'),
        improvementSign: $('#improvement-sign'),
        statGoalSub:     $('#stat-goal-sub'),
        statImprovementSub: $('#stat-improvement-sub'),
        adherenceRing:   $('#adherence-ring'),

        // Comparison
        barOptAdherence: $('#bar-opt-adherence'),
        barOptOutcome:   $('#bar-opt-outcome'),
        valOptAdherence: $('#val-opt-adherence'),
        valOptOutcome:   $('#val-opt-outcome'),
        valOptGoal:      $('#val-opt-goal'),
        barStdAdherence: $('#bar-std-adherence'),
        barStdOutcome:   $('#bar-std-outcome'),
        valStdAdherence: $('#val-std-adherence'),
        valStdOutcome:   $('#val-std-outcome'),
        valStdGoal:      $('#val-std-goal'),
        comparisonVerdict: $('#comparison-verdict'),

        // System stats
        sysAccuracy: $('#sys-accuracy'),
        sysDataset:  $('#sys-dataset'),
        sysFeatures: $('#sys-features'),
        sysMethod:   $('#sys-method'),
    };

    // ══════════════════════════════════════════════════════════
    //  UTILITY HELPERS
    // ══════════════════════════════════════════════════════════

    function showLoading(msg = 'Optimizing your fitness plan…') {
        dom.loadingOverlay.querySelector('.loader-text').textContent = msg;
        dom.loadingOverlay.classList.remove('hidden');
    }

    function hideLoading() {
        dom.loadingOverlay.classList.add('hidden');
    }

    function showToast(message, type = 'info', duration = 4500) {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        dom.toastContainer.appendChild(toast);
        setTimeout(() => {
            toast.classList.add('removing');
            toast.addEventListener('animationend', () => toast.remove());
        }, duration);
    }

    async function apiFetch(url, options = {}) {
        const res = await fetch(url, {
            headers: { 'Content-Type': 'application/json' },
            ...options,
        });
        if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            throw new Error(errBody.message || `Request failed (${res.status})`);
        }
        return res.json();
    }

    // ══════════════════════════════════════════════════════════
    //  FORM HANDLING
    // ══════════════════════════════════════════════════════════

    function updateSliderLabels() {
        dom.exerciseFreqVal.textContent   = `${dom.exerciseFreq.value} sessions/week`;
        dom.availableHoursVal.textContent  = `${dom.availableHours.value} hrs`;
        dom.completionRateVal.textContent  = `${dom.completionRate.value}%`;
    }

    function getFormData() {
        return {
            age:                parseInt($('#age').value, 10),
            bmi:                parseFloat($('#bmi').value),
            exercise_frequency: parseInt(dom.exerciseFreq.value, 10),
            available_hours:    parseInt(dom.availableHours.value, 10),
            completion_rate:    parseInt(dom.completionRate.value, 10) / 100,
            fitness_level:      parseInt($('#fitness-level').value, 10),
        };
    }

    function validateForm() {
        const d = getFormData();
        if (d.age < 18 || d.age > 65)        { showToast('Age must be between 18 and 65.', 'error'); return false; }
        if (d.bmi < 15 || d.bmi > 50)         { showToast('BMI must be between 15 and 50.', 'error'); return false; }
        return true;
    }

    // Bind slider real-time updates
    dom.exerciseFreq.addEventListener('input', updateSliderLabels);
    dom.availableHours.addEventListener('input', updateSliderLabels);
    dom.completionRate.addEventListener('input', updateSliderLabels);
    updateSliderLabels();

    // ══════════════════════════════════════════════════════════
    //  ANIMATED COUNTER
    // ══════════════════════════════════════════════════════════

    function animateCounter(el, target, decimals = 0, duration = 1200) {
        const start = 0;
        const startTime = performance.now();
        function tick(now) {
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);
            // ease-out cubic
            const ease = 1 - Math.pow(1 - progress, 3);
            const current = start + (target - start) * ease;
            el.textContent = current.toFixed(decimals);
            if (progress < 1) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
    }

    function setAdherenceRing(percent) {
        const circumference = 2 * Math.PI * 52; // r=52
        const offset = circumference - (percent / 100) * circumference;
        dom.adherenceRing.style.strokeDasharray = `${circumference}`;
        // Set initial offset, then animate
        dom.adherenceRing.style.strokeDashoffset = `${circumference}`;
        requestAnimationFrame(() => {
            dom.adherenceRing.style.strokeDashoffset = `${offset}`;
        });
    }

    // ══════════════════════════════════════════════════════════
    //  API: GET RECOMMENDATION
    // ══════════════════════════════════════════════════════════

    async function getRecommendation() {
        if (!validateForm()) return;
        showLoading('Calculating your optimal goal…');
        try {
            const response = await apiFetch('/api/recommend', {
                method: 'POST',
                body: JSON.stringify(getFormData()),
            });
            const rec = response.recommendation;
            displayRecommendation(rec);
            showToast('Your optimized plan is ready!', 'success');
        } catch (err) {
            console.error(err);
            showToast(`Error: ${err.message}`, 'error');
        } finally {
            hideLoading();
        }
    }

    function displayRecommendation(rec) {
        // Show sections
        dom.resultsSection.classList.remove('hidden');
        dom.analyticsSection.classList.remove('hidden');

        // Smooth scroll
        setTimeout(() => {
            dom.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);

        // ── Stat cards ──
        const goal = rec.optimal_goal;
        const adhPct = Math.round(rec.adherence_probability * 100);
        const utilityGain = rec.utility_gain_pct;

        animateCounter(dom.statGoal, goal, 2);
        animateCounter(dom.statAdherence, adhPct, 0);
        animateCounter(dom.statImprovement, Math.abs(utilityGain), 1);

        dom.improvementSign.textContent = utilityGain >= 0 ? '+' : '−';
        dom.improvementSign.style.color = utilityGain >= 0
            ? 'var(--accent-success)'
            : 'var(--accent-danger)';

        dom.statGoalSub.textContent = `vs standard ${rec.standard_goal} kg/week`;
        dom.statImprovementSub.textContent = `utility gain vs standard`;

        setAdherenceRing(adhPct);

        // ── Comparison card ──
        const optAdh = Math.round(rec.adherence_probability * 100);
        const stdAdh = Math.round(rec.standard_adherence * 100);
        const optOutcome = (rec.optimal_goal * 8 * rec.adherence_probability).toFixed(1);
        const stdOutcome = (rec.standard_goal * 8 * rec.standard_adherence).toFixed(1);

        dom.valOptAdherence.textContent = `${optAdh}%`;
        dom.valStdAdherence.textContent = `${stdAdh}%`;
        dom.valOptOutcome.textContent   = `${optOutcome} kg`;
        dom.valStdOutcome.textContent   = `${stdOutcome} kg`;
        dom.valOptGoal.textContent      = goal.toFixed(2);
        dom.valStdGoal.textContent      = rec.standard_goal.toFixed(2);

        // Animate bars
        setTimeout(() => {
            dom.barOptAdherence.style.width = `${Math.min(optAdh, 100)}%`;
            dom.barStdAdherence.style.width = `${Math.min(stdAdh, 100)}%`;
            dom.barOptOutcome.style.width   = `${Math.min((parseFloat(optOutcome) / 10) * 100, 100)}%`;
            dom.barStdOutcome.style.width   = `${Math.min((parseFloat(stdOutcome) / 10) * 100, 100)}%`;
        }, 200);

        // Verdict
        const diff = optAdh - stdAdh;
        dom.comparisonVerdict.innerHTML = diff > 0
            ? `🎯 Optimized approach improves adherence by <strong>${diff}%</strong> over the standard one-size-fits-all target.`
            : `Optimization analysis complete.`;

        // ── Load charts ──
        loadAdherenceCurves();
        renderComparisonChart({
            optimized: { adherence: optAdh, improvement: rec.expected_improvement * 100, completion: optAdh },
            standard:  { adherence: stdAdh, improvement: rec.standard_improvement * 100, completion: stdAdh },
        });
        renderCohortChart(null);
    }

    // ══════════════════════════════════════════════════════════
    //  API: RUN SIMULATION
    // ══════════════════════════════════════════════════════════

    async function runSimulation() {
        showLoading('Running 500-user simulation…');
        try {
            const response = await apiFetch('/api/simulate', {
                method: 'POST',
                body: JSON.stringify({ n_users: 500 }),
            });
            const sim = response.simulation;
            displaySimulation(sim);
            showToast('Simulation complete!', 'success');
        } catch (err) {
            console.error(err);
            showToast(`Simulation error: ${err.message}`, 'error');
        } finally {
            hideLoading();
        }
    }

    function displaySimulation(sim) {
        // Show sections
        dom.resultsSection.classList.remove('hidden');
        dom.analyticsSection.classList.remove('hidden');

        // Smooth scroll
        setTimeout(() => {
            dom.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);

        const summary = sim.summary;

        // ── Stat cards ──
        const optGoal = summary.optimized_mean_goal;
        const optW8 = Math.round(summary.optimized_mean_adherence_week8 * 100);
        const stdW8 = Math.round(summary.standard_mean_adherence_week8 * 100);
        const liftPct = summary.adherence_lift_week8_pct;

        animateCounter(dom.statGoal, optGoal, 2);
        animateCounter(dom.statAdherence, optW8, 0);
        animateCounter(dom.statImprovement, Math.abs(optW8 - stdW8), 0);

        dom.improvementSign.textContent = '+';
        dom.improvementSign.style.color = 'var(--accent-success)';
        dom.statGoalSub.textContent = `avg optimized goal (${sim.n_users} users)`;
        dom.statImprovementSub.textContent = `percentage point advantage at week 8`;

        setAdherenceRing(optW8);

        // ── Comparison card ──
        const optW1 = Math.round(summary.optimized_mean_adherence_week1 * 100);
        const stdW1 = Math.round(summary.standard_mean_adherence_week1 * 100);

        dom.valOptAdherence.textContent = `${optW8}%`;
        dom.valStdAdherence.textContent = `${stdW8}%`;
        dom.valOptOutcome.textContent   = `${optW1}% → ${optW8}%`;
        dom.valStdOutcome.textContent   = `${stdW1}% → ${stdW8}%`;
        dom.valOptGoal.textContent      = optGoal.toFixed(2);
        dom.valStdGoal.textContent      = summary.standard_goal.toFixed(2);

        setTimeout(() => {
            dom.barOptAdherence.style.width = `${Math.min(optW8, 100)}%`;
            dom.barStdAdherence.style.width = `${Math.min(stdW8, 100)}%`;
            dom.barOptOutcome.style.width   = `${Math.min(optW1, 100)}%`;
            dom.barStdOutcome.style.width   = `${Math.min(stdW1, 100)}%`;
        }, 200);

        const diff = optW8 - stdW8;
        dom.comparisonVerdict.innerHTML = `🎯 Optimized approach achieves <strong>${optW8}%</strong> adherence at 8 weeks vs <strong>${stdW8}%</strong> standard — a <strong>${diff} percentage point</strong> improvement across ${sim.n_users} users.`;

        // ── Charts with actual simulation curves ──
        const curves = sim.weekly_curves;
        renderAdherenceCurve({
            weeks: curves.weeks,
            optimized: curves.optimized.map(v => Math.round(v * 100)),
            standard: curves.standard.map(v => Math.round(v * 100)),
        });

        renderComparisonChart({
            optimized: { adherence: optW8, improvement: liftPct, completion: optW1 },
            standard:  { adherence: stdW8, improvement: 0, completion: stdW1 },
        });

        renderCohortChart(null);
    }

    // ══════════════════════════════════════════════════════════
    //  API: ADHERENCE CURVES
    // ══════════════════════════════════════════════════════════

    async function loadAdherenceCurves() {
        try {
            const response = await apiFetch('/api/adherence-curve');
            const curves = response.curves;
            renderAdherenceCurve({
                weeks: curves.weeks,
                optimized: curves.optimized.map(v => Math.round(v * 100)),
                standard: curves.standard.map(v => Math.round(v * 100)),
            });
        } catch (err) {
            console.warn('Could not load adherence curves:', err);
        }
    }

    // ══════════════════════════════════════════════════════════
    //  API: SYSTEM STATS
    // ══════════════════════════════════════════════════════════

    async function loadStats() {
        try {
            const response = await apiFetch('/api/stats');
            const stats = response.stats;
            dom.sysAccuracy.textContent = `${(stats.accuracy * 100).toFixed(1)}%`;
            dom.sysDataset.textContent  = stats.dataset_size?.toLocaleString() ?? '—';
            dom.sysFeatures.textContent = stats.feature_names?.length ?? '6';
            dom.sysMethod.textContent   = 'SciPy Bounded';
        } catch {
            // Silently fail — stats are informational
        }
    }

    // ══════════════════════════════════════════════════════════
    //  CHARTS — Chart.js 4.x
    // ══════════════════════════════════════════════════════════

    const chartDefaults = {
        font: { family: "'Inter', sans-serif" },
        color: '#a0a0cc',
    };

    const darkGrid = {
        color: 'rgba(255,255,255,0.06)',
        drawBorder: false,
    };

    const darkTooltip = {
        backgroundColor: 'rgba(15,15,40,0.92)',
        titleColor: '#f0f0ff',
        bodyColor: '#a0a0cc',
        borderColor: 'rgba(255,255,255,0.1)',
        borderWidth: 1,
        padding: 14,
        cornerRadius: 10,
        titleFont: { weight: '700', size: 13 },
        bodyFont: { size: 12 },
        displayColors: true,
        boxPadding: 6,
    };

    // ── Adherence Curve (Line) ──
    function renderAdherenceCurve(data) {
        const ctx = $('#chart-adherence').getContext('2d');
        if (adherenceChart) adherenceChart.destroy();

        const weeks = data.weeks || [1, 2, 3, 4, 5, 6, 7, 8];
        const opt = data.optimized || [];
        const std = data.standard || [];

        const cyanGradient = ctx.createLinearGradient(0, 0, 0, ctx.canvas.clientHeight);
        cyanGradient.addColorStop(0, 'rgba(0,212,255,0.25)');
        cyanGradient.addColorStop(1, 'rgba(0,212,255,0.0)');

        const orangeGradient = ctx.createLinearGradient(0, 0, 0, ctx.canvas.clientHeight);
        orangeGradient.addColorStop(0, 'rgba(245,158,11,0.18)');
        orangeGradient.addColorStop(1, 'rgba(245,158,11,0.0)');

        adherenceChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: weeks.map((w) => `Week ${w}`),
                datasets: [
                    {
                        label: 'Optimized',
                        data: opt,
                        borderColor: '#00d4ff',
                        backgroundColor: cyanGradient,
                        fill: true,
                        tension: 0.35,
                        pointBackgroundColor: '#00d4ff',
                        pointBorderColor: '#0a0a1a',
                        pointBorderWidth: 2,
                        pointRadius: 5,
                        pointHoverRadius: 7,
                        borderWidth: 2.5,
                    },
                    {
                        label: 'Standard',
                        data: std,
                        borderColor: '#f59e0b',
                        backgroundColor: orangeGradient,
                        fill: true,
                        tension: 0.35,
                        pointBackgroundColor: '#f59e0b',
                        pointBorderColor: '#0a0a1a',
                        pointBorderWidth: 2,
                        pointRadius: 5,
                        pointHoverRadius: 7,
                        borderWidth: 2.5,
                        borderDash: [6, 3],
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: true,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: {
                        labels: { ...chartDefaults, usePointStyle: true, pointStyle: 'circle', padding: 20 },
                    },
                    tooltip: {
                        ...darkTooltip,
                        callbacks: {
                            label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y}%`
                        }
                    },
                },
                scales: {
                    x: {
                        grid: darkGrid,
                        ticks: { color: '#a0a0cc', font: { size: 11 } },
                    },
                    y: {
                        grid: darkGrid,
                        ticks: { color: '#a0a0cc', font: { size: 11 }, callback: (v) => v + '%' },
                        min: 0,
                        max: 100,
                    },
                },
            },
        });
    }

    // ── Comparison Bar Chart ──
    function renderComparisonChart(data) {
        const ctx = $('#chart-comparison').getContext('2d');
        if (comparisonChart) comparisonChart.destroy();

        const categories = ['Adherence Rate', 'Expected Improvement', 'Completion Score'];
        const optData = [data.optimized.adherence, data.optimized.improvement, data.optimized.completion];
        const stdData = [data.standard.adherence, data.standard.improvement, data.standard.completion];

        comparisonChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: categories,
                datasets: [
                    {
                        label: 'Optimized',
                        data: optData,
                        backgroundColor: 'rgba(0,212,255,0.7)',
                        borderColor: '#00d4ff',
                        borderWidth: 1,
                        borderRadius: 6,
                        borderSkipped: false,
                    },
                    {
                        label: 'Standard',
                        data: stdData,
                        backgroundColor: 'rgba(245,158,11,0.55)',
                        borderColor: '#f59e0b',
                        borderWidth: 1,
                        borderRadius: 6,
                        borderSkipped: false,
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: true,
                plugins: {
                    legend: {
                        labels: { ...chartDefaults, usePointStyle: true, pointStyle: 'rectRounded', padding: 20 },
                    },
                    tooltip: darkTooltip,
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: '#a0a0cc', font: { size: 11 } },
                    },
                    y: {
                        grid: darkGrid,
                        ticks: { color: '#a0a0cc', font: { size: 11 } },
                        beginAtZero: true,
                    },
                },
            },
        });
    }

    // ── Cohort Doughnut Chart ──
    function renderCohortChart(distribution) {
        const ctx = $('#chart-cohort').getContext('2d');
        if (cohortChart) cohortChart.destroy();

        const labels = distribution
            ? Object.keys(distribution)
            : ['Beginner', 'Intermediate', 'Advanced', 'Elite'];
        const values = distribution
            ? Object.values(distribution)
            : [35, 40, 18, 7];
        const colors = ['#00d4ff', '#7c3aed', '#10b981', '#f59e0b'];
        const hoverColors = ['#33e0ff', '#9b5fff', '#34d399', '#fbbf24'];

        cohortChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels,
                datasets: [{
                    data: values,
                    backgroundColor: colors,
                    hoverBackgroundColor: hoverColors,
                    borderColor: 'rgba(10,10,26,0.8)',
                    borderWidth: 3,
                    hoverOffset: 8,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: true,
                cutout: '62%',
                plugins: {
                    legend: {
                        position: 'right',
                        labels: {
                            ...chartDefaults,
                            usePointStyle: true,
                            pointStyle: 'circle',
                            padding: 18,
                            font: { size: 13, family: "'Inter', sans-serif" },
                        },
                    },
                    tooltip: darkTooltip,
                },
            },
        });
    }

    // ══════════════════════════════════════════════════════════
    //  HERO PARTICLES (Canvas)
    // ══════════════════════════════════════════════════════════

    function initParticles() {
        const canvas = dom.heroCanvas;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        let w, h, particles;

        function resize() {
            w = canvas.width  = canvas.parentElement.clientWidth;
            h = canvas.height = canvas.parentElement.clientHeight;
        }

        function createParticles() {
            const count = Math.floor((w * h) / 18000);
            particles = Array.from({ length: Math.min(count, 80) }, () => ({
                x: Math.random() * w,
                y: Math.random() * h,
                r: Math.random() * 1.8 + 0.4,
                dx: (Math.random() - 0.5) * 0.3,
                dy: (Math.random() - 0.5) * 0.3,
                o: Math.random() * 0.4 + 0.1,
            }));
        }

        function draw() {
            ctx.clearRect(0, 0, w, h);
            for (const p of particles) {
                p.x += p.dx;
                p.y += p.dy;
                if (p.x < 0 || p.x > w) p.dx *= -1;
                if (p.y < 0 || p.y > h) p.dy *= -1;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(0,212,255,${p.o})`;
                ctx.fill();
            }

            // Draw connections
            for (let i = 0; i < particles.length; i++) {
                for (let j = i + 1; j < particles.length; j++) {
                    const dx = particles[i].x - particles[j].x;
                    const dy = particles[i].y - particles[j].y;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist < 120) {
                        ctx.beginPath();
                        ctx.moveTo(particles[i].x, particles[i].y);
                        ctx.lineTo(particles[j].x, particles[j].y);
                        ctx.strokeStyle = `rgba(0,212,255,${0.06 * (1 - dist / 120)})`;
                        ctx.lineWidth = 0.6;
                        ctx.stroke();
                    }
                }
            }
            requestAnimationFrame(draw);
        }

        resize();
        createParticles();
        draw();
        window.addEventListener('resize', () => {
            resize();
            createParticles();
        });
    }

    // ══════════════════════════════════════════════════════════
    //  HERO FLOATING SHAPES
    // ══════════════════════════════════════════════════════════

    function initHeroShapes() {
        const container = dom.heroShapes;
        if (!container) return;

        const shapes = [
            { type: 'rect', w: 28, h: 28, top: '12%', left: '8%', delay: 0 },
            { type: 'circle', w: 18, h: 18, top: '25%', left: '85%', delay: 1.5 },
            { type: 'rect', w: 22, h: 22, top: '60%', left: '5%', delay: 3 },
            { type: 'circle', w: 32, h: 32, top: '70%', left: '90%', delay: 0.8 },
            { type: 'triangle', w: 0, h: 0, top: '18%', left: '75%', delay: 2.2 },
            { type: 'rect', w: 16, h: 16, top: '82%', left: '20%', delay: 4 },
            { type: 'circle', w: 24, h: 24, top: '40%', left: '92%', delay: 1 },
            { type: 'triangle', w: 0, h: 0, top: '55%', left: '12%', delay: 2.8 },
            { type: 'rect', w: 20, h: 20, top: '8%', left: '45%', delay: 3.5 },
            { type: 'circle', w: 14, h: 14, top: '90%', left: '60%', delay: 0.4 },
        ];

        shapes.forEach((s) => {
            const el = document.createElement('div');
            el.classList.add('hero-shape', s.type);
            if (s.w) el.style.width = s.w + 'px';
            if (s.h) el.style.height = s.h + 'px';
            el.style.top = s.top;
            el.style.left = s.left;
            el.style.animationDelay = s.delay + 's';
            el.style.animationDuration = (6 + Math.random() * 6) + 's';
            container.appendChild(el);
        });
    }

    // ══════════════════════════════════════════════════════════
    //  SCROLL REVEAL (Intersection Observer)
    // ══════════════════════════════════════════════════════════

    function initScrollReveal() {
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('visible');
                    }
                });
            },
            { threshold: 0.12 }
        );

        // Add .reveal to cards & sections after they become visible
        $$('.glass-card, .section-header, .stat-card').forEach((el) => {
            el.classList.add('reveal');
            observer.observe(el);
        });
    }

    // ══════════════════════════════════════════════════════════
    //  EVENT BINDINGS
    // ══════════════════════════════════════════════════════════

    dom.form.addEventListener('submit', (e) => {
        e.preventDefault();
        getRecommendation();
    });

    dom.btnSimulate.addEventListener('click', () => {
        runSimulation();
    });

    // ══════════════════════════════════════════════════════════
    //  INIT
    // ══════════════════════════════════════════════════════════

    function init() {
        initParticles();
        initHeroShapes();
        initScrollReveal();
        loadStats();
    }

    // Fire when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();

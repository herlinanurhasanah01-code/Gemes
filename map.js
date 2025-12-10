let selectedLayer = null;
let compareLayer = null;
let compareData = null;
let compareProvinceName = null;


const map = L.map('map', {
    preferCanvas: true
}).setView([-2.5, 118], 5);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 12,
    attribution: '© OpenStreetMap contributors'
}).addTo(map);

function styleFeature(feature) {
    return {
        color: '#2c3e50',
        weight: 1,
        fillColor: '#ddd',
        fillOpacity: 0.6
    };
}

function highlight(e) {
    const layer = e.target;
    layer.setStyle({
        weight: 2,
        fillOpacity: 0.8,
        fillColor: '#ffc'
    });
    layer.bringToFront();
}

function resetHighlight(e) {
    if (selectedLayer === e.target) return;
    geojsonLayer.resetStyle(e.target);
}

let chart = null;
const ctx = document.getElementById('chart').getContext('2d');

function createEmptyChart() {
    if (chart) chart.destroy();
    chart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [{
                label: 'GHI (kWh/m²/day)',
                data: [],
                tension: 0.2,
                pointRadius: 2
            }]
        },
        options: {
            responsive: true,
            scales: {
                x: {
                    title: {
                        display: true,
                        text: 'Periode (YYYY-MM)'
                    }
                },
                y: {
                    title: {
                        display: true,
                        text: 'GHI (kWh/m²/day)'
                    }
                }
            },
            plugins: {
                legend: {
                    display: false
                }
            }
        }
    });
}
createEmptyChart();

const detailGrid = document.getElementById("detail-grid");

function setStatus(msg) {
    document.querySelector('.loader').textContent = msg;
}

let geojsonLayer = null;
setStatus('Memuat peta...');

try {
    geojsonLayer = L.geoJSON(geojsonData, {
        style: styleFeature,
        onEachFeature: (feature, layer) => {
    layer.on({
        mouseover: highlight,
        mouseout: resetHighlight,
        click: () => onProvinceClick(feature, layer),
        // Mengembalikan event contextmenu untuk perbandingan
        contextmenu: (e) => {
            e.originalEvent.preventDefault();
            handleCompare(feature);
        }
    });
        }
    }).addTo(map);

    map.fitBounds(geojsonLayer.getBounds(), {
        padding: [20, 20]
    });

    setStatus('Peta siap — klik provinsi');
} catch (err) {
    console.error(err);
    setStatus('Error memuat peta dari variable');
    alert('Gagal memuat GeoJSON provinsi dari variable.');
}

async function handleCompare(feature) {
    const name = feature.properties?.Propinsi || "Provinsi";

    // Kalau provinsi utama sama dengan pembanding → batalkan
    if (selectedLayer && selectedLayer.feature === feature) {
        document.getElementById("compareStatus").innerHTML =
            `<span style="color:#b00">Tidak dapat membandingkan provinsi dengan dirinya sendiri.</span>`;
        document.getElementById("compareInfo").innerHTML = ""; 
        return;
    }

    // Reset warna layer pembanding lama
    if (compareLayer) geojsonLayer.resetStyle(compareLayer);

    // Cari layer dari feature ini
    compareLayer = geojsonLayer.getLayers().find(l => l.feature === feature);

    // Styling layer pembanding (biru)
    compareLayer.setStyle({
        fillColor: "#66a3ff",
        fillOpacity: 0.7,
        weight: 2
    });

    compareProvinceName = name;
    document.getElementById("compareStatus").innerHTML =
        `<strong>${name}</strong> (provinsi pembanding)`;
    
    document.getElementById("compareInfo").innerHTML = `
        <div style="text-align:center; padding: 20px;">
            <i class="fas fa-spinner fa-spin"></i> Memuat data...
        </div>`;


    // Ambil centroid
    const centroid = turf.centroid(feature);
    const [lon, lat] = centroid.geometry.coordinates;

    // Ambil data PVGIS
    const url =
        `https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?` +
        `outputformat=json&lat=${lat}&lon=${lon}` +
        `&raddatabase=PVGIS-ERA5&peakpower=1&loss=14` +
        `&angle=35&aspect=0&usehorizon=1&browser=0`;

    const proxy = `https://pm.warungceria.my.id/cross.php?url=` + encodeURIComponent(url);

    try {
        const res = await fetch(proxy);
        const data = await res.json();

        const monthly = data?.outputs?.monthly?.fixed;
        if (!monthly) throw new Error("Data pembanding tidak ditemukan");

        compareData = monthly.map(m => m["H(i)_m"]);
        updateCompareStats(compareData, name);
        updateChartComparison();


        updateChartComparison();
    } catch (err) {
        console.error(err);
        document.getElementById("compareInfo").innerHTML =
            `<span style="color:#b00">Gagal memuat data pembanding: ${err.message}</span>`;
    }
}

async function onProvinceClick(feature, layer) {
    scrollToDetail()
    const name = feature.properties ?
        (feature.properties.name || feature.properties.NAME_1 || feature.properties.Propinsi) :
        "Provinsi";

    document.querySelector(".prov-name").textContent = name;
    setStatus("Menentukan centroid...");

    const centroid = turf.centroid(feature);
    const [lon, lat] = centroid.geometry.coordinates;

    layer.setStyle({
        fillColor: "#ffd"
    });

    setStatus("Mengambil data PVGIS...");



    try {
        const apiURL =
            `https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?` +
            `outputformat=json&lat=${lat}&lon=${lon}` +
            `&raddatabase=PVGIS-ERA5&peakpower=1&loss=14` +
            `&angle=35&aspect=0&usehorizon=1&browser=0`;

        const proxy = `https://pm.warungceria.my.id/cross.php?url=` + encodeURIComponent(apiURL);

        const res = await fetch(proxy);
        if (!res.ok) throw new Error("PVGIS fetch failed: " + res.status);

        const data = await res.json();

        const monthly = data?.outputs?.monthly?.fixed;
        if (!monthly) throw new Error("Data bulanan tidak ditemukan");

        const labels = monthly.map(m => m.month);
        const values = monthly.map(m => m["H(i)_m"]); 
        // simpan data provinsi utama
        window.mainValues = values;

        // Jika sudah ada provinsi pembanding → update grafik
        if (compareData) updateChartComparison();

        if (chart) chart.destroy();
        chart = new Chart(ctx, {
            type: "line",
            data: {
                labels,
                datasets: [{
                    label: "GHI (kWh/m²/bulan)",
                    data: values,
                    tension: 0.2,
                    pointRadius: 3
                }]
            },
            options: {
                scales: {
                    x: {
                        title: {
                            display: true,
                            text: "Bulan"
                        }
                    },
                    y: {
                        title: {
                            display: true,
                            text: "GHI (kWh/m²)"
                        }
                    }
                }
            }
        });

        // Statistik untuk provinsi utama
        const meanAll = mean(values);
        const maxVal = Math.max(...values);
        const minVal = Math.min(...values);
        const harianValues = values.map(v => v / 30);
        
        const minPlts = 4.1;
        const cocokPlts = mean(harianValues) >= minPlts; 

        const stats = document.getElementById("stats");
        stats.innerHTML = "";
        stats.appendChild(card("Rata-rata", formatNum(meanAll) + " kWh/m²"));
        stats.appendChild(card("Tertinggi", formatNum(maxVal) + " kWh/m²"));
        stats.appendChild(card("Terendah", formatNum(minVal) + " kWh/m²"));
        stats.appendChild(card("Koordinat", `lat: ${lat.toFixed(4)}, lon: ${lon.toFixed(4)}`));

       // ... di dalam async function onProvinceClick(feature, layer) { ...

// ... (kode untuk menghitung meanAll, maxVal, minVal, harianValues, dan cocokPlts)

        document.getElementById("explain").innerHTML = `
            <h4 style="margin-bottom: 15px; font-size: 1.2em; color: #212529;">Analisis Penyinaran (${name})</h4>

            <div class="stat-list">
                <div class="stat-item">
                    <span class="stat-label">Rata-rata GHI Bulanan</span>
                    <span class="stat-value">${formatNum(meanAll)} kWh/m²</span>
                </div>
                <div class="stat-item">
                    <span class="stat-label">Bulan Tertinggi</span>
                    <span class="stat-value">${formatNum(maxVal)} kWh/m²</span>
                </div>
                <div class="stat-item">
                    <span class="stat-label">Bulan Terendah</span>
                    <span class="stat-value">${formatNum(minVal)} kWh/m²</span>
                </div>
                <div class="stat-item summary">
                    <span class="stat-label">Rata-rata GHI Harian</span>
                    <span class="stat-value">${formatNum(mean(harianValues))} kWh/m²/day</span>
                </div>
            </div>

            <div class="plts-suitability" style="
                margin-top: 20px; 
                padding: 10px; 
                border-radius: 6px; 
                background-color: ${cocokPlts ? '#e6ffe6' : '#fff0f0'}; 
                color: ${cocokPlts ? '#0a0' : '#b00'};
                font-weight: 600;
                text-align: center;
            ">
                <i class="fas fa-solar-panel"></i>
                ${cocokPlts ? 
                    'Cocok untuk instalasi PLTS (≥ ' + minPlts + ' kWh/m²/day)' : 
                    'Kurang cocok untuk instalasi PLTS (< ' + minPlts + ' kWh/m²/day)'}
            </div>
        `;


        setStatus("Data berhasil dimuat");

        if (selectedLayer) {
            geojsonLayer.resetStyle(selectedLayer);
        }

        selectedLayer = layer;

        layer.setStyle({
            fillColor: "#ffcc00",
            fillOpacity: 0.8,
            weight: 2
        });



    } catch (err) {
        console.error(err);
        setStatus("Gagal memuat data PVGIS");
        document.getElementById("explain").innerHTML = "Error: " + err.message;
    }


}
function updateChartComparison() {
    if (!chart) return;
    if (!compareData) return;

    // Hapus grafik lama
    chart.destroy();

    // Label dari chart utama
    const labels = chart.data.labels;

    chart = new Chart(ctx, {
        type: "line",
        data: {
            labels: labels,
            datasets: [
                {
                    label: "Provinsi utama",
                    data: window.mainValues,
                    tension: 0.2,
                    borderWidth: 2,
                    pointRadius: 3
                },
                {
                    label: `Pembanding: ${compareProvinceName}`,
                    data: compareData,
                    tension: 0.2,
                    borderDash: [5, 5], 
                    borderWidth: 2,
                    pointRadius: 3
                }
            ]
        },
        options: {
            responsive: true,
            scales: {
                x: { title: { display: true, text: "Bulan" } },
                y: { title: { display: true, text: "GHI (kWh/m²)" } }
            }
        }
    });
}

function updateCompareStats(values, name) {
    const meanAll = mean(values);
    const maxVal = Math.max(...values);
    const minVal = Math.min(...values);
    const harian = values.map(v => v / 30);
    const minPlts = 4.1;
    const cocok = mean(harian) >= minPlts;

    // Struktur Card yang lebih menarik
    document.getElementById("compareInfo").innerHTML = `
        <div class="compare-card-container">
            <h4 style="margin: 0 0 15px 0; font-size: 1.2em; color: #212529; text-align: center; border-bottom: 2px solid #ddd; padding-bottom: 8px;">
                ${name.toUpperCase()}
            </h4>
            
            <div class="stat-list">
                <div class="stat-item">
                    <span class="stat-label">Rata-rata Bulanan</span>
                    <span class="stat-value">${formatNum(meanAll)} kWh/m²</span>
                </div>
                <div class="stat-item">
                    <span class="stat-label">Tertinggi (Bulan)</span>
                    <span class="stat-value">${formatNum(maxVal)} kWh/m²</span>
                </div>
                <div class="stat-item">
                    <span class="stat-label">Terendah (Bulan)</span>
                    <span class="stat-value">${formatNum(minVal)} kWh/m²</span>
                </div>
                <div class="stat-item summary">
                    <span class="stat-label">Rata-rata Harian</span>
                    <span class="stat-value">${formatNum(mean(harian))} kWh/m²/day</span>
                </div>
            </div>

            <div class="plts-suitability" style="
                margin-top: 15px; 
                padding: 10px; 
                border-radius: 6px; 
                background-color: ${cocok ? '#e6ffe6' : '#fff0f0'}; 
                color: ${cocok ? '#0a0' : '#b00'};
                font-weight: 600;
                text-align: center;
            ">
                <i class="fas fa-solar-panel"></i>
                ${cocok ?
                    `Cocok untuk PLTS (≥ ${minPlts} kWh/m²/day)` :
                    `Kurang cocok untuk PLTS (< ${minPlts} kWh/m²/day)`
                }
            </div>
        </div>
    `;
}
function card(title, val) {
    const d = document.createElement('div');
    d.className = 'stat-card';
    d.innerHTML =
        `<div style="font-size:12px;color:#666">${title}</div><div style="font-weight:700;margin-top:6px">${val}</div>`;
    return d;
}

function mean(arr) {
    if (!arr || arr.length === 0) return 0;
    return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function formatNum(x) {
    return (Math.round(x * 100) / 100).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function linearTrend(values) {
    const n = values.length;
    if (n === 0) return 0;
    let sumX = 0,
        sumY = 0,
        sumXY = 0,
        sumX2 = 0;
    for (let i = 0; i < n; i++) {
        const x = i;
        const y = values[i];
        sumX += x;
        sumY += y;
        sumXY += x * y;
        sumX2 += x * x;
    }
    const denom = (n * sumX2 - sumX * sumX);
    if (denom === 0) return 0;
    const slope = (n * sumXY - sumX * sumY) / denom;
    return slope;
}

function scrollToDetail() {
    const el = document.getElementById("detail-grid");
    if (!el) return;
    el.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}
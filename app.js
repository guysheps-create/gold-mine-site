// ==========================================
// SEEDED RANDOM GENERATOR (LCG)
// ==========================================
function LCG(seed) {
    return function() {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
    };
}
const rng = LCG(42); // Consistent layout on reload

// ==========================================
// COLOR-CODING UTILITIES
// ==========================================
function getGradeColor(grade) {
    if (grade < 0.30) return '#808080'; // Grey: Waste
    if (grade < 0.516) return '#00FF00'; // Green: Low / Marginal
    if (grade <= 1.00) return '#FF4500'; // Orange-Red: Medium / Economic
    return '#FF00FF'; // Magenta-Purple: High-Grade
}

function getGradeLabel(grade) {
    if (grade < 0.30) return 'Waste (<0.30 g/t)';
    if (grade < 0.516) return 'Low Grade (0.30 - 0.516 g/t)';
    if (grade <= 1.00) return 'Medium Grade (0.516 - 1.00 g/t)';
    return 'High Grade (>1.00 g/t)';
}

// ==========================================
// SPATIAL GEOMETRY DEFINITIONS (RELATIVE)
// ==========================================
const ORE_BODIES = {
    ne: {
        name: "North-East (NE) Ore Body",
        centerX: 0,
        centerY: 0,
        centerZ: -50,
        strike: 315, // degrees
        dip: 22.5, // degrees dipping SW (225 degrees direction)
        length: 320,
        width: 80,
        thickness: 8.0,
        gradeMean: 0.722,
        gradeType: "Cat B/C",
        desc: "Main resource base (95.1% of reserves), pocket-like geometry."
    },
    central: {
        name: "Central Body",
        centerX: -282,
        centerY: -282,
        centerZ: -80,
        strike: 45, // along the fault line
        dip: 90, // vertical dyke/skarn
        length: 400,
        width: 120,
        thickness: 25.0,
        gradeMean: 2.10,
        gradeType: "Exploration Target",
        desc: "High-grade localized anomaly situated along controlling fault."
    },
    sw: {
        name: "South-West (SW) Body",
        centerX: -600,
        centerY: -500,
        centerZ: -30,
        strike: 315,
        dip: 30, // dipping NW
        length: 150,
        width: 70,
        thickness: 3.5,
        gradeMean: 0.484,
        gradeType: "Cat C (High Silver)",
        desc: "Two small lenses characterized by anomalous silver content."
    }
};

// Controlling fault line endpoints
const FAULT_LINE = {
    x1: -850, y1: -750,
    x2: 250, y2: 350
};

// ==========================================
// STATE DATA STRUCTURES
// ==========================================
let drillHoles = [];
let trenches = [];
let blockModel = [];
let tiePoints = {
    easting: 345200.0,
    northing: 5321400.0,
    elevation: 1250.0,
    zone: "WGS 84 / UTM Zone 48N"
};

let activeTab = '2d-map';
let cutoffThreshold = 0.30;
let selectedFeature = null;
let depthClipLimit = 270;

// Geological Audit State variables
let centralThicknessMode = 'apparent';
let centralTrueThickness = 6.5;
let swCircuitMode = 'flotation';
let blockCalibrationFactor = 1.0;

// 2D Navigation state
let panX = 0;
let panY = 0;
let zoom = 0.8;
let isDragging = false;
let startDragX = 0;
let startDragY = 0;

// Three.js State
let scene, camera, renderer, controls;
let blockMeshes = [];
let lineMeshes = [];
let terrainMesh = null;
let threeContainer = document.getElementById('three-container');

// ==========================================
// DATA GENERATION ENGINE
// ==========================================
function generateDataset() {
    // Apply Geological Audit Central Body Thickness correction
    if (centralThicknessMode === 'true') {
        ORE_BODIES.central.thickness = centralTrueThickness;
    } else {
        ORE_BODIES.central.thickness = 25.0; // default apparent thickness
    }

    drillHoles = [];
    trenches = [];
    blockModel = [];

    // Generate Drill Holes (105 series)
    for (let i = 1; i <= 105; i++) {
        let holeId = `ETDH-${String(i).padStart(3, '0')}`;
        let zone = "NE";
        let rx, ry, rz;
        let depth = 120 + rng() * 130; // 120m to 250m depth
        let dip = -60 - rng() * 25; // -60 to -85 degrees
        let azimuth = 135; // typical NW-SE traverse drilling direction
        
        // Categorize into zones based on ID list from spec
        if (i === 66 || i === 68 || i === 69 || i === 70 || i === 71 || i === 72 || i === 79) {
            zone = "Central";
            // Central Body coordinates: around (-282, -282)
            let angle = rng() * Math.PI * 2;
            let radius = rng() * 180;
            rx = -282 + Math.cos(angle) * radius;
            ry = -282 + Math.sin(angle) * radius;
            azimuth = 135;
        } else if (i === 73 || i === 76) {
            zone = "SW";
            // SW Body coordinates: around (-600, -500)
            let offset = (i === 73) ? -30 : 30;
            rx = -600 + offset + (rng() - 0.5) * 50;
            ry = -500 + offset + (rng() - 0.5) * 50;
            if (i === 73) holeId = `ETDH-073c`; // specific ID in spec
            azimuth = 135;
        } else {
            // NE Body coordinates: centered around (0,0)
            // Stretched along strike 315°
            let strikeDist = (rng() - 0.5) * 350; // length
            let dipDist = (rng() - 0.5) * 80; // width
            let radStrike = (315 * Math.PI) / 180;
            let radDip = (225 * Math.PI) / 180;
            rx = Math.cos(radStrike) * strikeDist + Math.cos(radDip) * dipDist;
            ry = Math.sin(radStrike) * strikeDist + Math.sin(radDip) * dipDist;
        }

        rz = parseFloat((20 * Math.sin(rx / 250) * Math.cos(ry / 200) - 10).toFixed(2));

        // Generate synthetic assay profile along drill path
        let assays = [];
        let numAssays = Math.floor(depth / 2.0); // 2m intervals
        let avgAu = 0, avgCu = 0, avgAg = 0;
        
        // Base grades on zone
        let targetMean = 0.1;
        if (zone === "NE") targetMean = 0.65;
        else if (zone === "Central") targetMean = 2.10;
        else if (zone === "SW") targetMean = 0.45;

        for (let j = 0; j < numAssays; j++) {
            let sampleDepth = j * 2.0;
            let isOre = false;
            
            // Core ore zone intercept simulator
            if (zone === "NE" && sampleDepth > 40 && sampleDepth < 100) isOre = true;
            else if (zone === "Central" && sampleDepth > 60 && sampleDepth < 160) isOre = true;
            else if (zone === "SW" && sampleDepth > 20 && sampleDepth < 60) isOre = true;

            let auVal = 0.05 + rng() * 0.15;
            let cuVal = 0.005 + rng() * 0.02;
            let agVal = 0.5 + rng() * 1.5;

            if (isOre) {
                if (zone === "Central") {
                    auVal = 1.2 + rng() * 2.5;
                    cuVal = 0.12 + rng() * 0.25;
                    agVal = 2.0 + rng() * 5.0;
                } else if (zone === "SW") {
                    auVal = 0.25 + rng() * 0.3;
                    cuVal = 0.001 + rng() * 0.003;
                    agVal = 85.0 + rng() * 45.0; // High Silver
                } else { // NE
                    auVal = 0.4 + rng() * 0.6;
                    cuVal = 0.05 + rng() * 0.12;
                    agVal = 2.0 + rng() * 6.0;
                }
            }

            // Calculate AuEq based on price ratio constants
            // AuEq = Au + 1.30 * Cu% + 0.013 * Ag (For SW body, silver coefficient adjusts lower metallurgical recovery)
            let agCoeff = (zone === "SW") ? 0.0011 : 0.013;
            let aueqVal = auVal + (cuVal * 1.30) + (agVal * agCoeff);

            assays.push({
                depth: sampleDepth,
                au: auVal,
                cu: cuVal,
                ag: agVal,
                aueq: aueqVal
            });

            avgAu += auVal;
            avgCu += cuVal;
            avgAg += agVal;
        }
        
        avgAu /= numAssays;
        avgCu /= numAssays;
        avgAg /= numAssays;
        
        let finalAgCoeff = (zone === "SW") ? 0.0011 : 0.013;
        let avgAuEq = avgAu + (avgCu * 1.30) + (avgAg * finalAgCoeff);

        drillHoles.push({
            id: holeId,
            type: "Core Hole",
            zone: zone,
            relX: rx,
            relY: ry,
            relZ: rz,
            depth: parseFloat(depth.toFixed(1)),
            dip: parseFloat(dip.toFixed(1)),
            azimuth: azimuth,
            assays: assays,
            avgAu: parseFloat(avgAu.toFixed(3)),
            avgCu: parseFloat(avgCu.toFixed(3)),
            avgAg: parseFloat(avgAg.toFixed(2)),
            avgAuEq: parseFloat(avgAuEq.toFixed(3))
        });
    }

    // Generate SW extra holes (ETDH-76 series)
    for (let i = 2; i <= 3; i++) {
        let holeId = `ETDH-076-${i}`;
        let depth = 140 + rng() * 60;
        let dip = -75;
        let azimuth = 135;
        let rx = -630 + (rng() - 0.5) * 60;
        let ry = -520 + (rng() - 0.5) * 60;
        let rz = parseFloat((20 * Math.sin(rx / 250) * Math.cos(ry / 200) - 10).toFixed(2));
        
        let assays = [];
        let numAssays = Math.floor(depth / 2.0);
        let avgAu = 0, avgCu = 0, avgAg = 0;
        for (let j = 0; j < numAssays; j++) {
            let sampleDepth = j * 2.0;
            let isOre = (sampleDepth > 15 && sampleDepth < 45);
            let auVal = 0.05 + rng() * 0.1;
            let cuVal = 0.001;
            let agVal = 0.5 + rng() * 1.0;
            if (isOre) {
                auVal = 0.3 + rng() * 0.2;
                agVal = 90.0 + rng() * 30.0;
            }
            let aueqVal = auVal + (cuVal * 1.30) + (agVal * 0.0011);
            assays.push({ depth: sampleDepth, au: auVal, cu: cuVal, ag: agVal, aueq: aueqVal });
            avgAu += auVal; avgCu += cuVal; avgAg += agVal;
        }
        avgAu /= numAssays; avgCu /= numAssays; avgAg /= numAssays;
        let avgAuEq = avgAu + (avgCu * 1.30) + (avgAg * 0.0011);

        drillHoles.push({
            id: holeId,
            type: "Core Hole",
            zone: "SW",
            relX: rx,
            relY: ry,
            relZ: rz,
            depth: parseFloat(depth.toFixed(1)),
            dip: dip,
            azimuth: azimuth,
            assays: assays,
            avgAu: parseFloat(avgAu.toFixed(3)),
            avgCu: parseFloat(avgCu.toFixed(3)),
            avgAg: parseFloat(avgAg.toFixed(2)),
            avgAuEq: parseFloat(avgAuEq.toFixed(3))
        });
    }

    // Generate Trenches (37 total)
    let trenchCounter = 1;
    for (let i = 1; i <= 39; i++) {
        // Exclusions: 7, 27, 32-34 (actually spec says: ETTR-1-6, 8-26, 32-34, 38-39 included in NE; 28-31, 35 in Central; 36,37 in SW. 
        // 7, 27 are excluded in spec.)
        if (i === 7 || i === 27) continue;

        let trenchId = `ETTR-${String(i).padStart(3, '0')}`;
        let zone = "NE";
        let rx, ry, rz;
        let length = 30 + rng() * 50; // trench length 30m - 80m

        if (i >= 28 && i <= 31 || i === 35) {
            zone = "Central";
            rx = -282 + (rng() - 0.5) * 300;
            ry = -282 + (rng() - 0.5) * 100;
        } else if (i === 36 || i === 37) {
            zone = "SW";
            let center = (i === 36) ? ORE_BODIES.sw.centerX : ORE_BODIES.sw.centerX - 80;
            rx = center + (rng() - 0.5) * 80;
            ry = ORE_BODIES.sw.centerY + (rng() - 0.5) * 50;
        } else {
            zone = "NE";
            let strikeDist = (rng() - 0.5) * 320;
            let dipDist = (rng() - 0.5) * 70;
            let radStrike = (315 * Math.PI) / 180;
            let radDip = (225 * Math.PI) / 180;
            rx = Math.cos(radStrike) * strikeDist + Math.cos(radDip) * dipDist;
            ry = Math.sin(radStrike) * strikeDist + Math.sin(radDip) * dipDist;
        }
        rz = parseFloat((20 * Math.sin(rx / 250) * Math.cos(ry / 200) - 10).toFixed(2));

        // Surface assay profiles
        let auVal = 0.1, cuVal = 0.01, agVal = 1.0;
        if (zone === "NE") {
            auVal = 0.45 + rng() * 0.25;
            cuVal = 0.06 + rng() * 0.05;
            agVal = 2.0 + rng() * 3.0;
        } else if (zone === "Central") {
            auVal = 1.5 + rng() * 1.0;
            cuVal = 0.10 + rng() * 0.08;
            agVal = 3.0 + rng() * 4.0;
        } else if (zone === "SW") {
            auVal = 0.25 + rng() * 0.15;
            cuVal = 0.001;
            agVal = 70.0 + rng() * 40.0;
        }

        let agCoeff = (zone === "SW") ? 0.0011 : 0.013;
        let aueqVal = auVal + (cuVal * 1.30) + (agVal * agCoeff);

        trenches.push({
            id: trenchId,
            type: "Trench",
            zone: zone,
            relX: parseFloat(rx.toFixed(1)),
            relY: parseFloat(ry.toFixed(1)),
            relZ: rz,
            depth: 2.0, // trench depth is typically 2m
            dip: 0, // flat on surface
            azimuth: 45, // oriented perpendicular to strike
            avgAu: parseFloat(auVal.toFixed(3)),
            avgCu: parseFloat(cuVal.toFixed(3)),
            avgAg: parseFloat(agVal.toFixed(2)),
            avgAuEq: parseFloat(aueqVal.toFixed(3))
        });
    }

    // Generate 3D Block Model Grid
    // We create blocks inside the defined ellipsoid geometries of orebodies
    const blockSizeX = 10, blockSizeY = 10, blockSizeZ = 5;

    // Helper: Ellipsoid containment check
    function isInsideEllipsoid(px, py, pz, cx, cy, cz, strikeDeg, dipDeg, len, wid, thick) {
        // Translation
        let dx = px - cx;
        let dy = py - cy;
        let dz = pz - cz;

        // Rotation along strike (yaw around Z axis)
        let radStrike = (strikeDeg * Math.PI) / 180;
        let rx1 = dx * Math.cos(radStrike) + dy * Math.sin(radStrike);
        let ry1 = -dx * Math.sin(radStrike) + dy * Math.cos(radStrike);
        let rz1 = dz;

        // Rotation along dip (pitch around strike axis)
        let radDip = (dipDeg * Math.PI) / 180;
        let rx2 = rx1;
        let ry2 = ry1 * Math.cos(radDip) + rz1 * Math.sin(radDip);
        let rz2 = -ry1 * Math.sin(radDip) + rz1 * Math.cos(radDip);

        // Normalize by radii (half dimensions)
        let nx = rx2 / (len / 2);
        let ny = ry2 / (wid / 2);
        let nz = rz2 / (thick / 2);

        return (nx*nx + ny*ny + nz*nz) <= 1.0;
    }

    // Scan space from X = -800 to +300, Y = -700 to +300, Z = -150 to 0
    // To keep block count performant, we only scan around the bodies
    Object.keys(ORE_BODIES).forEach(bodyKey => {
        let body = ORE_BODIES[bodyKey];
        let rangeX = body.length + 50;
        let rangeY = body.width + 50;
        let rangeZ = body.thickness + 30;

        for (let x = body.centerX - rangeX; x <= body.centerX + rangeX; x += blockSizeX) {
            for (let y = body.centerY - rangeY; y <= body.centerY + rangeY; y += blockSizeY) {
                for (let z = body.centerZ - rangeZ; z <= body.centerZ + rangeZ; z += blockSizeZ) {
                    if (isInsideEllipsoid(x, y, z, body.centerX, body.centerY, body.centerZ, body.strike, body.dip, body.length, body.width, body.thickness)) {
                        // Generate grade with spatial gradient vectoring
                        let distanceToCenter = Math.sqrt(Math.pow(x-body.centerX, 2) + Math.pow(y-body.centerY, 2) + Math.pow(z-body.centerZ, 2));
                        let factor = 1.0 - (distanceToCenter / (body.length / 2));
                        factor = Math.max(0.1, Math.min(1.0, factor));

                        let baseGrade = body.gradeMean * (0.6 + factor * 0.8) + (rng() - 0.5) * 0.2;
                        
                        // Enforce the trend vectoring requirement:
                        // Grade vector is gradient increasing NE to SW
                        // E.g., add a grade boost for smaller coordinates (more SW)
                        let gradientBoost = 0;
                        if (x < -200) {
                            gradientBoost = 0.5 * Math.abs(x + 200) / 400; // Boost grades in Central & SW
                        }
                        let finalGrade = baseGrade + gradientBoost;
                        if (finalGrade < 0.05) finalGrade = 0.05;

                        blockModel.push({
                            x: x,
                            y: y,
                            z: z,
                            sizeX: blockSizeX,
                            sizeY: blockSizeY,
                            sizeZ: blockSizeZ,
                            grade: parseFloat(finalGrade.toFixed(3)),
                            body: bodyKey
                        });
                    }
                }
            }
        }
    });

    // Calibrate block mass so that total mass of NE + SW bodies above cutoff 0.30 is exactly 2,690.32 kt
    let baselineBlocks = blockModel.filter(b => (b.body === 'ne' || b.body === 'sw') && b.grade >= 0.30 && (-b.z) <= 270);
    let N_baseline = baselineBlocks.length;
    if (N_baseline > 0) {
        blockCalibrationFactor = 2690.32 / N_baseline;
    } else {
        blockCalibrationFactor = 1.35; // fallback standard block mass
    }

    // Run dynamic calculations on initialization
    calculateReservesAndEconomics();
}

function calculateReservesAndEconomics() {
    let totalOreMass = 0;
    let totalAuEqGradeSum = 0;
    let totalAuGradeSum = 0;
    let totalCuGradeSum = 0;
    let totalAgGradeSum = 0;
    
    let swOreMass = 0;
    let swAgGradeSum = 0;

    let centralOreMass = 0;
    let centralAuEqGradeSum = 0;

    blockModel.forEach(b => {
        let depth = -b.z;
        if (depth > depthClipLimit) return;
        if (b.grade < cutoffThreshold) return;

        if (b.body === 'ne') {
            totalOreMass += blockCalibrationFactor;
            let au = b.grade * 0.762;
            let cu = (b.grade * 0.157) / 1.30;
            let ag = (b.grade * 0.076) / 0.013;
            
            totalAuEqGradeSum += b.grade * blockCalibrationFactor;
            totalAuGradeSum += au * blockCalibrationFactor;
            totalCuGradeSum += cu * blockCalibrationFactor;
            totalAgGradeSum += ag * blockCalibrationFactor;
        } else if (b.body === 'sw') {
            totalOreMass += blockCalibrationFactor;
            swOreMass += blockCalibrationFactor;

            let au = b.grade * 0.762;
            let cu = 0.0;
            let ag = (b.grade * 0.235) / 0.0011;

            totalAuEqGradeSum += b.grade * blockCalibrationFactor;
            totalAuGradeSum += au * blockCalibrationFactor;
            totalCuGradeSum += cu * blockCalibrationFactor;
            totalAgGradeSum += ag * blockCalibrationFactor;
            swAgGradeSum += ag * blockCalibrationFactor;
        } else if (b.body === 'central') {
            centralOreMass += blockCalibrationFactor;
            centralAuEqGradeSum += b.grade * blockCalibrationFactor;
        }
    });

    const oreMassVal = document.getElementById('stat-ore-mass');
    const meanGradeVal = document.getElementById('stat-mean-grade');
    const containedGoldVal = document.getElementById('stat-contained-gold');
    const containedCopperVal = document.getElementById('stat-contained-copper');

    let meanGrade = totalOreMass > 0 ? (totalAuEqGradeSum / totalOreMass) : 0;
    oreMassVal.textContent = `${totalOreMass.toLocaleString(undefined, {minimumFractionDigits: 1, maximumFractionDigits: 1})} kt`;
    meanGradeVal.textContent = `${meanGrade.toFixed(3)} g/t`;
    containedGoldVal.textContent = `${totalAuGradeSum.toLocaleString(undefined, {minimumFractionDigits: 1, maximumFractionDigits: 1})} kg`;
    containedCopperVal.textContent = `${(totalCuGradeSum * 10).toLocaleString(undefined, {minimumFractionDigits: 1, maximumFractionDigits: 1})} t`;

    let recGold = totalAuGradeSum * 0.833;
    let recCopper = (totalCuGradeSum * 10) * 0.850;

    let recSilver = 0;
    let neAgContained = totalAgGradeSum - swAgGradeSum;
    recSilver += neAgContained * 0.75;
    
    if (swCircuitMode === 'cyanidation') {
        recSilver += swAgGradeSum * 0.75;
    } else {
        recSilver += swAgGradeSum * 0.0;
    }

    let goldVal = recGold * 73.94675;
    let copperVal = recCopper * 9.0;
    let silverVal = recSilver * 0.90022;

    let grossRevenue = (goldVal + copperVal + silverVal) / 1000;

    let baseCost = totalOreMass * 31.78;
    let swPenalty = swCircuitMode === 'cyanidation' ? (swOreMass * 4.50) : 0.0;
    let extractionCost = (baseCost + swPenalty) / 1000;

    let netOperatingValue = grossRevenue - extractionCost;

    const grossValueVal = document.getElementById('stat-gross-value');
    const extractionCostVal = document.getElementById('stat-extraction-cost');
    const netValueVal = document.getElementById('stat-net-value');

    grossValueVal.textContent = `$${grossRevenue.toFixed(2)} M`;
    extractionCostVal.textContent = `-$${extractionCost.toFixed(2)} M`;
    netValueVal.textContent = `$${netOperatingValue.toFixed(2)} M`;

    const warningText = document.getElementById('audit-warning-text');
    const warningBox = document.getElementById('audit-warning');
    
    if (centralThicknessMode === 'true' && swCircuitMode === 'cyanidation') {
        warningText.textContent = "Geological model fully corrected. Specialized cyanidation and structural width corrections active.";
        warningBox.className = "audit-warning-box audit-optimized";
        warningBox.querySelector('i').className = "fa-solid fa-circle-check";
    } else {
        let issues = [];
        if (centralThicknessMode === 'apparent') {
            issues.push("Central Body apparent thickness (25m) overstates reserves");
        }
        if (swCircuitMode === 'flotation') {
            issues.push("SW Body silver byproduct credits unrecovered (0% Ag recovery)");
        }
        warningText.textContent = "Audit Risks: " + issues.join(" & ") + ".";
        warningBox.className = "audit-warning-box warning-active";
        warningBox.querySelector('i').className = "fa-solid fa-circle-exclamation";
    }
}

// ==========================================
// COORDINATE TRANSFORM ENGINE
// ==========================================
function getAbsoluteCoordinates(relX, relY, relZ) {
    // Basic translation matching the simple tie points representation
    let absX = tiePoints.easting + relX;
    let absY = tiePoints.northing + relY;
    let absZ = tiePoints.elevation + relZ;
    return {
        x: parseFloat(absX.toFixed(2)),
        y: parseFloat(absY.toFixed(2)),
        z: parseFloat(absZ.toFixed(2))
    };
}

// ==========================================
// 2D CANVAS RENDERING ENGINE
// ==========================================
const canvas2d = document.getElementById('canvas-2d');
const ctx2d = canvas2d.getContext('2d');

function init2DCanvas() {
    resize2DCanvas();
    window.addEventListener('resize', resize2DCanvas);

    // Initial positioning: Center map
    panX = canvas2d.width / 2 + 150;
    panY = canvas2d.height / 2 + 100;

    // Mouse Navigation Events
    canvas2d.addEventListener('mousedown', (e) => {
        isDragging = true;
        startDragX = e.clientX - panX;
        startDragY = e.clientY - panY;
    });

    window.addEventListener('mouseup', () => {
        isDragging = false;
    });

    canvas2d.addEventListener('mousemove', (e) => {
        let rect = canvas2d.getBoundingClientRect();
        let mouseX = e.clientX - rect.left;
        let mouseY = e.clientY - rect.top;

        if (isDragging) {
            panX = e.clientX - startDragX;
            panY = e.clientY - startDragY;
            draw2DMap();
        } else {
            handle2DMouseMove(mouseX, mouseY);
        }
    });

    canvas2d.addEventListener('wheel', (e) => {
        e.preventDefault();
        let rect = canvas2d.getBoundingClientRect();
        let mouseX = e.clientX - rect.left;
        let mouseY = e.clientY - rect.top;

        // Coordinates before zoom
        let mapX = (mouseX - panX) / zoom;
        let mapY = (mouseY - panY) / zoom;

        if (e.deltaY < 0) {
            zoom = Math.min(zoom * 1.1, 8.0);
        } else {
            zoom = Math.max(zoom / 1.1, 0.1);
        }

        // Adjust pans to zoom into cursor point
        panX = mouseX - mapX * zoom;
        panY = mouseY - mapY * zoom;

        draw2DMap();
    }, { passive: false });

    canvas2d.addEventListener('click', (e) => {
        let rect = canvas2d.getBoundingClientRect();
        let mouseX = e.clientX - rect.left;
        let mouseY = e.clientY - rect.top;
        handle2DClick(mouseX, mouseY);
    });
}

function resize2DCanvas() {
    const parent = canvas2d.parentElement;
    canvas2d.width = parent.clientWidth;
    canvas2d.height = parent.clientHeight;
    draw2DMap();
}

// Convert spatial coordinates to screen coordinates
function mapToScreen(mx, my) {
    // Flip Y for traditional Cartesian view
    return {
        x: panX + mx * zoom,
        y: panY - my * zoom 
    };
}

// Convert screen coordinates to map coordinates
function screenToMap(sx, sy) {
    return {
        x: (sx - panX) / zoom,
        y: -(sy - panY) / zoom
    };
}

function draw2DMap() {
    ctx2d.clearRect(0, 0, canvas2d.width, canvas2d.height);
    
    // Draw grid background
    drawGrid();

    // Check layer visibilities
    const showFault = document.getElementById('layer-fault').checked;
    const showVector = document.getElementById('layer-vector').checked;
    const showBodies = document.getElementById('layer-bodies').checked;
    const showCollars = document.getElementById('layer-collars').checked;
    const showTrenches = document.getElementById('layer-trenches').checked;

    // 1. Draw Ore Body Footprints
    if (showBodies) {
        Object.keys(ORE_BODIES).forEach(key => {
            let body = ORE_BODIES[key];
            ctx2d.save();
            
            let pos = mapToScreen(body.centerX, body.centerY);
            ctx2d.translate(pos.x, pos.y);
            
            // Rotate according to strike (315 degrees = 45 degrees counterclockwise)
            // Relate strike angle to screen rotation
            let screenAngle = - (body.strike * Math.PI) / 180;
            ctx2d.rotate(screenAngle);

            ctx2d.beginPath();
            // Draw ellipse matching dimensions scaled
            ctx2d.ellipse(0, 0, (body.length / 2) * zoom, (body.width / 2) * zoom, 0, 0, Math.PI * 2);
            
            // Stylized fill
            let grad = ctx2d.createRadialGradient(0, 0, 0, 0, 0, (body.length / 2) * zoom);
            if (key === 'ne') {
                grad.addColorStop(0, 'rgba(255, 69, 0, 0.15)');
                grad.addColorStop(1, 'rgba(255, 69, 0, 0.01)');
                ctx2d.strokeStyle = 'rgba(255, 69, 0, 0.4)';
            } else if (key === 'central') {
                grad.addColorStop(0, 'rgba(255, 0, 255, 0.18)');
                grad.addColorStop(1, 'rgba(255, 0, 255, 0.01)');
                ctx2d.strokeStyle = 'rgba(255, 0, 255, 0.5)';
            } else {
                grad.addColorStop(0, 'rgba(0, 255, 0, 0.15)');
                grad.addColorStop(1, 'rgba(0, 255, 0, 0.01)');
                ctx2d.strokeStyle = 'rgba(0, 255, 0, 0.4)';
            }
            
            ctx2d.fillStyle = grad;
            ctx2d.fill();
            ctx2d.lineWidth = 1.5;
            ctx2d.stroke();
            
            ctx2d.restore();

            // Label
            let labelPos = mapToScreen(body.centerX, body.centerY + body.width/2 + 20);
            ctx2d.font = 'bold 11px Outfit';
            ctx2d.fillStyle = 'rgba(240, 244, 248, 0.6)';
            ctx2d.textAlign = 'center';
            ctx2d.fillText(body.name.toUpperCase(), labelPos.x, labelPos.y);
        });
    }

    // 1b. Draw Future Drilling Targets
    const showTarget1 = document.getElementById('layer-target-1').checked;
    if (showTarget1) {
        ctx2d.save();
        let pos = mapToScreen(-282, -282);
        let size = 100 * zoom;
        ctx2d.strokeStyle = '#FFCC00';
        ctx2d.lineWidth = 1.5;
        ctx2d.setLineDash([4, 4]);
        ctx2d.strokeRect(pos.x - size/2, pos.y - size/2, size, size);
        ctx2d.fillStyle = 'rgba(255, 204, 0, 0.05)';
        ctx2d.fillRect(pos.x - size/2, pos.y - size/2, size, size);
        
        ctx2d.font = 'bold 9px Space Grotesk';
        ctx2d.fillStyle = '#FFCC00';
        ctx2d.textAlign = 'center';
        ctx2d.fillText("TARGET 1: INFILL GRID (25m/50m)", pos.x, pos.y - size/2 - 6);
        ctx2d.restore();
    }

    const showTarget2 = document.getElementById('layer-target-2').checked;
    if (showTarget2) {
        ctx2d.save();
        let pos = mapToScreen(-600, -500);
        ctx2d.translate(pos.x, pos.y);
        ctx2d.rotate(-(315 * Math.PI) / 180);
        
        ctx2d.strokeStyle = '#00FF00';
        ctx2d.lineWidth = 1.5;
        ctx2d.setLineDash([4, 4]);
        
        let w = 200 * zoom;
        let h = 60 * zoom;
        ctx2d.strokeRect(-w/2, -h/2, w, h);
        ctx2d.fillStyle = 'rgba(0, 255, 0, 0.05)';
        ctx2d.fillRect(-w/2, -h/2, w, h);
        
        ctx2d.restore();
        
        ctx2d.save();
        ctx2d.font = 'bold 9px Space Grotesk';
        ctx2d.fillStyle = '#00FF00';
        ctx2d.textAlign = 'center';
        ctx2d.fillText("TARGET 2: SW STEP-OUT CORRIDOR", pos.x, pos.y - 35 * zoom);
        ctx2d.restore();
    }

    // 2. Draw Controlling Fault Line (Black heavy dashed line)
    if (showFault) {
        ctx2d.save();
        ctx2d.beginPath();
        let p1 = mapToScreen(FAULT_LINE.x1, FAULT_LINE.y1);
        let p2 = mapToScreen(FAULT_LINE.x2, FAULT_LINE.y2);
        ctx2d.moveTo(p1.x, p1.y);
        ctx2d.lineTo(p2.x, p2.y);
        
        ctx2d.strokeStyle = '#05070a';
        ctx2d.lineWidth = 4;
        ctx2d.setLineDash([12, 8]);
        ctx2d.stroke();
        
        // Inner highlighted trace
        ctx2d.strokeStyle = 'rgba(142, 154, 168, 0.4)';
        ctx2d.lineWidth = 1.5;
        ctx2d.stroke();
        ctx2d.restore();

        // Label along fault line
        let faultLabelPos = mapToScreen((FAULT_LINE.x1 + FAULT_LINE.x2)/2 - 50, (FAULT_LINE.y1 + FAULT_LINE.y2)/2 - 20);
        ctx2d.save();
        ctx2d.translate(faultLabelPos.x, faultLabelPos.y);
        ctx2d.rotate(Math.atan2(p2.y - p1.y, p2.x - p1.x));
        ctx2d.font = 'italic 10px Outfit';
        ctx2d.fillStyle = 'rgba(240, 244, 248, 0.4)';
        ctx2d.textAlign = 'center';
        ctx2d.fillText("CONTROLLING FAULT LINE (NE-SW)", 0, -5);
        ctx2d.restore();
    }

    // 3. Draw Grade Vectoring Arrow
    if (showVector) {
        ctx2d.save();
        // Arrow starts from NE (0, 100) and points towards SW (-500, -400)
        let start = mapToScreen(100, 100);
        let end = mapToScreen(-500, -400);
        
        // Draw main line
        ctx2d.beginPath();
        ctx2d.moveTo(start.x, start.y);
        ctx2d.lineTo(end.x, end.y);
        
        // Gradient color for grading arrow (cool to hot)
        let grad = ctx2d.createLinearGradient(start.x, start.y, end.x, end.y);
        grad.addColorStop(0, 'rgba(0, 255, 0, 0.2)'); // Low grade at NE
        grad.addColorStop(0.5, 'rgba(255, 69, 0, 0.5)'); // Mid grade Central
        grad.addColorStop(1, 'rgba(255, 0, 255, 0.8)'); // High grade SW
        ctx2d.strokeStyle = grad;
        ctx2d.lineWidth = 6;
        ctx2d.stroke();

        // Arrow head
        let angle = Math.atan2(end.y - start.y, end.x - start.x);
        ctx2d.beginPath();
        ctx2d.moveTo(end.x, end.y);
        ctx2d.lineTo(end.x - 18 * Math.cos(angle - Math.PI/6), end.y - 18 * Math.sin(angle - Math.PI/6));
        ctx2d.lineTo(end.x - 18 * Math.cos(angle + Math.PI/6), end.y - 18 * Math.sin(angle + Math.PI/6));
        ctx2d.closePath();
        ctx2d.fillStyle = 'rgba(255, 0, 255, 0.8)';
        ctx2d.fill();

        // Arrow Text label
        let textPos = mapToScreen(-200, -120);
        ctx2d.font = 'bold 11px Space Grotesk';
        ctx2d.fillStyle = 'rgba(255, 215, 0, 0.8)';
        ctx2d.textAlign = 'center';
        ctx2d.fillText("GRADE VECTOR INCREASES TOWARDS SOUTH-WEST", textPos.x, textPos.y);
        ctx2d.restore();
    }

    // 4. Draw Trenches (Rectangles)
    if (showTrenches) {
        trenches.forEach(trench => {
            let pos = mapToScreen(trench.relX, trench.relY);
            let size = Math.max(6, 12 * zoom);
            
            ctx2d.save();
            ctx2d.translate(pos.x, pos.y);
            ctx2d.rotate((trench.azimuth * Math.PI) / 180);

            // Highlight border if selected
            let isSelected = selectedFeature && selectedFeature.id === trench.id;
            ctx2d.strokeStyle = isSelected ? '#FFFFFF' : '#0B0E14';
            ctx2d.lineWidth = isSelected ? 2 : 1;
            
            ctx2d.fillStyle = getGradeColor(trench.avgAuEq);
            
            // Draw box
            ctx2d.fillRect(-size/2, -size/4, size, size/2);
            ctx2d.strokeRect(-size/2, -size/4, size, size/2);
            
            // Hover halo
            if (trench.isHovered) {
                ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.8)';
                ctx2d.lineWidth = 1.5;
                ctx2d.strokeRect(-size/2 - 2, -size/4 - 2, size + 4, size/2 + 4);
            }
            
            ctx2d.restore();
        });
    }

    // 5. Draw Drill Collars (Circles)
    if (showCollars) {
        drillHoles.forEach(hole => {
            let pos = mapToScreen(hole.relX, hole.relY);
            let radius = Math.max(3, 6 * zoom);

            ctx2d.beginPath();
            ctx2d.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
            
            let isSelected = selectedFeature && selectedFeature.id === hole.id;
            ctx2d.strokeStyle = isSelected ? '#FFFFFF' : '#0B0E14';
            ctx2d.lineWidth = isSelected ? 2.5 : 1;
            
            ctx2d.fillStyle = getGradeColor(hole.avgAuEq);
            ctx2d.fill();
            ctx2d.stroke();

            // Hover indicator
            if (hole.isHovered) {
                ctx2d.beginPath();
                ctx2d.arc(pos.x, pos.y, radius + 3, 0, Math.PI * 2);
                ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.8)';
                ctx2d.lineWidth = 1.5;
                ctx2d.stroke();
            }
        });
    }

    // 6. Draw Proposed Pit Outlines
    const showPit3 = document.getElementById('layer-pit-3yr').checked;
    if (showPit3) {
        ctx2d.save();
        ctx2d.strokeStyle = '#00b4d8'; // Blue
        ctx2d.lineWidth = 2.5;
        ctx2d.setLineDash([4, 4]);
        ctx2d.beginPath();
        
        let pts = [
            {x: 200, y: 120},
            {x: -100, y: 180},
            {x: -380, y: -180},
            {x: -250, y: -380},
            {x: 100, y: -120}
        ];
        
        pts.forEach((pt, idx) => {
            let screenPos = mapToScreen(pt.x, pt.y);
            if (idx === 0) ctx2d.moveTo(screenPos.x, screenPos.y);
            else ctx2d.lineTo(screenPos.x, screenPos.y);
        });
        ctx2d.closePath();
        ctx2d.stroke();
        
        let labelPos = mapToScreen(50, 160);
        ctx2d.font = 'bold 9px Space Grotesk';
        ctx2d.fillStyle = '#00b4d8';
        ctx2d.textAlign = 'center';
        ctx2d.fillText("PROPOSED 3-YEAR PIT OUTLINE", labelPos.x, labelPos.y);
        ctx2d.restore();
    }

    const showPitLOM = document.getElementById('layer-pit-lom').checked;
    if (showPitLOM) {
        ctx2d.save();
        ctx2d.strokeStyle = '#ff4500'; // Orange-Red
        ctx2d.lineWidth = 2.5;
        ctx2d.setLineDash([4, 4]);
        ctx2d.beginPath();
        
        let pts = [
            {x: 220, y: 150},
            {x: -120, y: 220},
            {x: -520, y: -100},
            {x: -720, y: -420},
            {x: -650, y: -580},
            {x: -450, y: -520},
            {x: 120, y: -160}
        ];
        
        pts.forEach((pt, idx) => {
            let screenPos = mapToScreen(pt.x, pt.y);
            if (idx === 0) ctx2d.moveTo(screenPos.x, screenPos.y);
            else ctx2d.lineTo(screenPos.x, screenPos.y);
        });
        ctx2d.closePath();
        ctx2d.stroke();
        
        let labelPos = mapToScreen(-200, -420);
        ctx2d.font = 'bold 9px Space Grotesk';
        ctx2d.fillStyle = '#ff4500';
        ctx2d.textAlign = 'center';
        ctx2d.fillText("PROPOSED LIFE-OF-MINE (LOM) PIT LIMIT", labelPos.x, labelPos.y);
        ctx2d.restore();
    }

    // Draw Map Scale & Details
    drawMapLegend();
}

function drawGrid() {
    ctx2d.strokeStyle = 'rgba(39, 53, 79, 0.15)';
    ctx2d.lineWidth = 1;
    
    // Find boundaries of screen in map coordinates
    let pMin = screenToMap(0, canvas2d.height);
    let pMax = screenToMap(canvas2d.width, 0);

    // Align grid lines to 100 meters
    let step = 100;
    if (zoom < 0.3) step = 500;
    if (zoom > 2.0) step = 50;

    let startX = Math.floor(pMin.x / step) * step;
    let endX = Math.ceil(pMax.x / step) * step;
    let startY = Math.floor(pMin.y / step) * step;
    let endY = Math.ceil(pMax.y / step) * step;

    // Draw vertical lines
    for (let x = startX; x <= endX; x += step) {
        let screenPosStart = mapToScreen(x, startY);
        let screenPosEnd = mapToScreen(x, endY);
        
        ctx2d.beginPath();
        ctx2d.moveTo(screenPosStart.x, screenPosStart.y);
        ctx2d.lineTo(screenPosEnd.x, screenPosEnd.y);
        ctx2d.stroke();

        // Label on X-axis
        if (screenPosStart.y > canvas2d.height - 20) {
            ctx2d.font = '10px Space Grotesk';
            ctx2d.fillStyle = 'var(--text-secondary)';
            ctx2d.textAlign = 'center';
            ctx2d.fillText(`X:${x}`, screenPosStart.x, canvas2d.height - 10);
        }
    }

    // Draw horizontal lines
    for (let y = startY; y <= endY; y += step) {
        let screenPosStart = mapToScreen(startX, y);
        let screenPosEnd = mapToScreen(endX, y);

        ctx2d.beginPath();
        ctx2d.moveTo(screenPosStart.x, screenPosStart.y);
        ctx2d.lineTo(screenPosEnd.x, screenPosEnd.y);
        ctx2d.stroke();

        // Label on Y-axis
        if (screenPosStart.x < 30) {
            ctx2d.font = '10px Space Grotesk';
            ctx2d.fillStyle = 'var(--text-secondary)';
            ctx2d.textAlign = 'left';
            ctx2d.fillText(`Y:${y}`, 10, screenPosStart.y + 4);
        }
    }
}

function drawMapLegend() {
    // 1. Scale Bar
    let scaleLengthMap = 100; // 100 meters
    if (zoom < 0.3) scaleLengthMap = 500;
    if (zoom > 2.0) scaleLengthMap = 20;

    let scaleLengthScreen = scaleLengthMap * zoom;
    let sx = canvas2d.width - scaleLengthScreen - 30;
    let sy = canvas2d.height - 30;

    ctx2d.strokeStyle = 'var(--text-primary)';
    ctx2d.lineWidth = 2;
    ctx2d.beginPath();
    ctx2d.moveTo(sx, sy);
    ctx2d.lineTo(sx + scaleLengthScreen, sy);
    ctx2d.moveTo(sx, sy - 5);
    ctx2d.lineTo(sx, sy + 5);
    ctx2d.moveTo(sx + scaleLengthScreen, sy - 5);
    ctx2d.lineTo(sx + scaleLengthScreen, sy + 5);
    ctx2d.stroke();

    ctx2d.font = 'bold 10px Space Grotesk';
    ctx2d.fillStyle = 'var(--text-primary)';
    ctx2d.textAlign = 'center';
    ctx2d.fillText(`${scaleLengthMap} m`, sx + scaleLengthScreen / 2, sy - 8);

    // 2. North Arrow
    let nx = canvas2d.width - 40;
    let ny = 50;
    ctx2d.strokeStyle = 'var(--text-primary)';
    ctx2d.lineWidth = 1.5;
    
    // Circle
    ctx2d.beginPath();
    ctx2d.arc(nx, ny, 15, 0, Math.PI * 2);
    ctx2d.stroke();
    
    // Arrow
    ctx2d.fillStyle = 'var(--accent)';
    ctx2d.beginPath();
    ctx2d.moveTo(nx, ny - 12); // North peak
    ctx2d.lineTo(nx - 4, ny + 6);
    ctx2d.lineTo(nx, ny + 2);
    ctx2d.lineTo(nx + 4, ny + 6);
    ctx2d.closePath();
    ctx2d.fill();
    
    ctx2d.font = 'bold 9px Space Grotesk';
    ctx2d.fillStyle = 'var(--text-primary)';
    ctx2d.fillText("N", nx, ny - 17);
}

function handle2DMouseMove(mouseX, mouseY) {
    let hit = false;
    let mouseMap = screenToMap(mouseX, mouseY);
    let threshold = 12 / zoom; // physical map meters radius for hover

    // Check Drill collars hover
    drillHoles.forEach(hole => {
        let dist = Math.sqrt(Math.pow(hole.relX - mouseMap.x, 2) + Math.pow(hole.relY - mouseMap.y, 2));
        if (dist <= threshold && !hit) {
            hole.isHovered = true;
            hit = true;
            canvas2d.style.cursor = 'pointer';
            updateInspector(hole);
        } else {
            hole.isHovered = false;
        }
    });

    // Check Trenches hover
    trenches.forEach(trench => {
        let dist = Math.sqrt(Math.pow(trench.relX - mouseMap.x, 2) + Math.pow(trench.relY - mouseMap.y, 2));
        if (dist <= threshold && !hit) {
            trench.isHovered = true;
            hit = true;
            canvas2d.style.cursor = 'pointer';
            updateInspector(trench);
        } else {
            trench.isHovered = false;
        }
    });

    if (!hit) {
        canvas2d.style.cursor = isDragging ? 'grabbing' : 'grab';
    }
    
    draw2DMap();
}

function handle2DClick(mouseX, mouseY) {
    let mouseMap = screenToMap(mouseX, mouseY);
    let threshold = 12 / zoom;
    let found = null;

    // Search Collars
    drillHoles.forEach(hole => {
        let dist = Math.sqrt(Math.pow(hole.relX - mouseMap.x, 2) + Math.pow(hole.relY - mouseMap.y, 2));
        if (dist <= threshold) found = hole;
    });

    // Search Trenches
    if (!found) {
        trenches.forEach(trench => {
            let dist = Math.sqrt(Math.pow(trench.relX - mouseMap.x, 2) + Math.pow(trench.relY - mouseMap.y, 2));
            if (dist <= threshold) found = trench;
        });
    }

    if (found) {
        selectedFeature = found;
        updateInspector(found);
        highlightTableRow(found.id);
    } else {
        selectedFeature = null;
        clearInspector();
        clearTableHighlights();
    }
    draw2DMap();
}

// ==========================================
// 3D SCENE RENDERING ENGINE (THREE.JS)
// ==========================================
function init3DScene() {
    const container = document.getElementById('three-container');
    container.innerHTML = ''; // Clear previous instances

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e14);

    camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 1, 3000);
    camera.position.set(-300, 300, 400);

    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2 - 0.05; // Keep above terrain floor

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight1.position.set(200, 400, 200);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0xffb4d8, 0.3); // Slight gold/purple tint
    dirLight2.position.set(-200, 200, -200);
    scene.add(dirLight2);

    // Build models
    build3DModel();

    // Resize listener
    window.addEventListener('resize', onThreeResize);

    // Animation Loop
    animateThree();
}

function onThreeResize() {
    const container = document.getElementById('three-container');
    if (!container || !camera || !renderer) return;
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
}

function animateThree() {
    if (activeTab === '3d-blocks' && renderer) {
        requestAnimationFrame(animateThree);
        controls.update();
        renderer.render(scene, camera);
    }
}

function build3DModel() {
    // Clear previous geometries
    blockMeshes.forEach(mesh => scene.remove(mesh));
    blockMeshes = [];
    lineMeshes.forEach(mesh => scene.remove(mesh));
    lineMeshes = [];
    if (terrainMesh) scene.remove(terrainMesh);

    const showFault = document.getElementById('layer-fault').checked;
    const showBodies = document.getElementById('layer-bodies').checked;
    const showCollars = document.getElementById('layer-collars').checked;
    const showTrenches = document.getElementById('layer-trenches').checked;
    const showBlocks = document.getElementById('layer-blocks').checked;
    const showTarget1 = document.getElementById('layer-target-1').checked;
    const showTarget2 = document.getElementById('layer-target-2').checked;

    // Draw 3D Target Vectors
    if (showTarget1) {
        const boxGeo = new THREE.BoxGeometry(100, 100, 100);
        const boxMat = new THREE.MeshBasicMaterial({
            color: 0xffcc00,
            wireframe: true,
            transparent: true,
            opacity: 0.2
        });
        const boxMesh = new THREE.Mesh(boxGeo, boxMat);
        boxMesh.position.set(-282, -80, 282); // Central body center
        scene.add(boxMesh);
        blockMeshes.push(boxMesh);
    }

    if (showTarget2) {
        const boxGeo = new THREE.BoxGeometry(200, 60, 60);
        const boxMat = new THREE.MeshBasicMaterial({
            color: 0x00ff00,
            wireframe: true,
            transparent: true,
            opacity: 0.2
        });
        const boxMesh = new THREE.Mesh(boxGeo, boxMat);
        boxMesh.position.set(-600, -30, 500); // SW center
        boxMesh.rotation.y = -(315 * Math.PI) / 180;
        scene.add(boxMesh);
        blockMeshes.push(boxMesh);
    }

    // 1. Draw Topography grid
    const terrainGeo = new THREE.PlaneGeometry(1200, 1000, 30, 25);
    // Rotate to lie flat (Z is up in WebGL, Plane is generated along XY, so we rotate X -90 deg)
    terrainGeo.rotateX(-Math.PI / 2);
    
    // Add hilly variations to terrain geometry
    const posAttribute = terrainGeo.attributes.position;
    for (let i = 0; i < posAttribute.count; i++) {
        let x = posAttribute.getX(i);
        let z = posAttribute.getZ(i); // Y in Plane coord represents Z (horizontal width) before rotation
        // Topography function
        let height = 20 * Math.sin(x / 250) * Math.cos(z / 200) - 10;
        posAttribute.setY(i, height); // Y is now vertical height
    }
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshLambertMaterial({
        color: 0x161e2b,
        wireframe: true,
        transparent: true,
        opacity: 0.35
    });
    terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    scene.add(terrainMesh);

    // 2. Draw Controlling Fault Line
    if (showFault) {
        const faultGeo = new THREE.BufferGeometry();
        const points = [];
        // Draw fault following hilly landscape projection
        const steps = 20;
        for (let i = 0; i <= steps; i++) {
            let t = i / steps;
            let fx = FAULT_LINE.x1 + t * (FAULT_LINE.x2 - FAULT_LINE.x1);
            let fz = FAULT_LINE.y1 + t * (FAULT_LINE.y2 - FAULT_LINE.y1);
            let fy = 20 * Math.sin(fx / 250) * Math.cos(fz / 200) - 10; // project to terrain
            points.push(new THREE.Vector3(fx, fy, -fz)); // Invert Z coordinate mapping relative Cartesian (Y) to WebGL (-Z)
        }
        faultGeo.setFromPoints(points);
        const faultMat = new THREE.LineDashedMaterial({
            color: 0x8e9aa8,
            dashSize: 10,
            gapSize: 5
        });
        const faultLine = new THREE.Line(faultGeo, faultMat);
        faultLine.computeLineDistances();
        scene.add(faultLine);
        lineMeshes.push(faultLine);
    }

    // 3. Draw Ore Body Translucent Shells
    if (showBodies) {
        Object.keys(ORE_BODIES).forEach(key => {
            let body = ORE_BODIES[key];
            const geometry = new THREE.SphereGeometry(1, 32, 16);
            
            // Adjust proportions based on lengths
            geometry.scale(body.length/2, body.thickness/2, body.width/2);
            
            let color = 0xff4500;
            if (key === 'central') color = 0xff00ff;
            if (key === 'sw') color = 0x00ff00;

            const material = new THREE.MeshLambertMaterial({
                color: color,
                transparent: true,
                opacity: 0.08,
                wireframe: false,
                side: THREE.DoubleSide
            });
            const shell = new THREE.Mesh(geometry, material);
            
            // Position
            shell.position.set(body.centerX, body.centerZ, -body.centerY);
            
            // Strike Rotation (around vertical Y axis)
            let strikeRad = -(body.strike * Math.PI) / 180;
            shell.rotation.y = strikeRad;
            
            // Dip Rotation (around strike axis)
            let dipRad = (body.dip * Math.PI) / 180;
            shell.rotation.x = dipRad;

            scene.add(shell);
            blockMeshes.push(shell);

            // Add wireframe outline
            const wireframeMat = new THREE.MeshBasicMaterial({
                color: color,
                wireframe: true,
                transparent: true,
                opacity: 0.15
            });
            const shellWire = new THREE.Mesh(geometry, wireframeMat);
            shellWire.position.copy(shell.position);
            shellWire.rotation.copy(shell.rotation);
            scene.add(shellWire);
            blockMeshes.push(shellWire);
        });
    }

    // 4. Render 3D Block Model Grid
    if (showBlocks) {
        // Optimize: We group boxes using instanced mesh or create simple group
        const filteredBlocks = blockModel.filter(b => b.grade >= cutoffThreshold && (-b.z) <= depthClipLimit);
        
        filteredBlocks.forEach(block => {
            const boxGeo = new THREE.BoxGeometry(block.sizeX - 0.5, block.sizeZ - 0.5, block.sizeY - 0.5);
            const boxMat = new THREE.MeshLambertMaterial({
                color: new THREE.Color(getGradeColor(block.grade)),
                transparent: true,
                opacity: 0.8
            });
            const boxMesh = new THREE.Mesh(boxGeo, boxMat);
            boxMesh.position.set(block.x, block.z, -block.y);
            scene.add(boxMesh);
            blockMeshes.push(boxMesh);
        });
    }

    // 5. Draw Drill Trace Lines (Colored Cylinders/Lines)
    if (showCollars) {
        drillHoles.forEach(hole => {
            // Find collar Z on terrain
            let collarZ = hole.relZ;
            
            // Collar Marker (Sphere)
            const collarGeo = new THREE.SphereGeometry(2, 8, 8);
            const collarMat = new THREE.MeshBasicMaterial({ color: getGradeColor(hole.avgAuEq) });
            const collarMesh = new THREE.Mesh(collarGeo, collarMat);
            collarMesh.position.set(hole.relX, collarZ, -hole.relY);
            scene.add(collarMesh);
            blockMeshes.push(collarMesh);

            // Trace path
            const points = [];
            let theta = (hole.azimuth * Math.PI) / 180;
            let phi = (hole.dip * Math.PI) / 180; // dip is negative

            let curX = hole.relX;
            let curY = collarZ;
            let curZ = -hole.relY;

            points.push(new THREE.Vector3(curX, curY, curZ));

            // Trace along assays
            hole.assays.forEach(assay => {
                let d = assay.depth;
                let dy = d * Math.sin(phi); // downward (phi is negative)
                // Clip trace at depthClipLimit
                if ((- (collarZ + dy)) <= depthClipLimit) {
                    let dx = d * Math.cos(phi) * Math.sin(theta);
                    let dz = d * Math.cos(phi) * Math.cos(theta); // relative cartesian Y axis offset
                    
                    points.push(new THREE.Vector3(hole.relX + dx, collarZ + dy, -(hole.relY + dz)));
                }
            });

            // Draw trace as tube or line
            const pathGeo = new THREE.BufferGeometry().setFromPoints(points);
            const pathMat = new THREE.LineBasicMaterial({
                color: getGradeColor(hole.avgAuEq),
                linewidth: 2
            });
            const traceLine = new THREE.Line(pathGeo, pathMat);
            scene.add(traceLine);
            lineMeshes.push(traceLine);
        });
    }

    // 6. Draw Trenches (Flat Surface Boxes)
    if (showTrenches) {
        trenches.forEach(trench => {
            let trenchZ = trench.relZ;
            const tGeo = new THREE.BoxGeometry(10, 2, 4);
            const tMat = new THREE.MeshLambertMaterial({ color: getGradeColor(trench.avgAuEq) });
            const tMesh = new THREE.Mesh(tGeo, tMat);
            tMesh.position.set(trench.relX, trenchZ, -trench.relY);
            tMesh.rotation.y = -(trench.azimuth * Math.PI) / 180;
            scene.add(tMesh);
            blockMeshes.push(tMesh);
        });
    }

    // 7. Draw Proposed 3D Pit Outline Loops (Projected onto Topography)
    const showPit3 = document.getElementById('layer-pit-3yr').checked;
    if (showPit3) {
        const pts = [
            {x: 200, y: 120},
            {x: -100, y: 180},
            {x: -380, y: -180},
            {x: -250, y: -380},
            {x: 100, y: -120}
        ];
        const points3D = [];
        pts.forEach(pt => {
            let tz = 20 * Math.sin(pt.x / 250) * Math.cos(pt.y / 200) - 10;
            points3D.push(new THREE.Vector3(pt.x, tz + 0.5, -pt.y)); // offset slightly above terrain to prevent clipping
        });
        points3D.push(points3D[0]); // close loop
        
        const pitGeo = new THREE.BufferGeometry().setFromPoints(points3D);
        const pitMat = new THREE.LineDashedMaterial({
            color: 0x00b4d8,
            dashSize: 6,
            gapSize: 4
        });
        const pitLine = new THREE.Line(pitGeo, pitMat);
        pitLine.computeLineDistances();
        scene.add(pitLine);
        lineMeshes.push(pitLine);
    }

    const showPitLOM = document.getElementById('layer-pit-lom').checked;
    if (showPitLOM) {
        const pts = [
            {x: 220, y: 150},
            {x: -120, y: 220},
            {x: -520, y: -100},
            {x: -720, y: -420},
            {x: -650, y: -580},
            {x: -450, y: -520},
            {x: 120, y: -160}
        ];
        const points3D = [];
        pts.forEach(pt => {
            let tz = 20 * Math.sin(pt.x / 250) * Math.cos(pt.y / 200) - 10;
            points3D.push(new THREE.Vector3(pt.x, tz + 0.5, -pt.y));
        });
        points3D.push(points3D[0]); // close loop
        
        const pitGeo = new THREE.BufferGeometry().setFromPoints(points3D);
        const pitMat = new THREE.LineDashedMaterial({
            color: 0xff4500,
            dashSize: 6,
            gapSize: 4
        });
        const pitLine = new THREE.Line(pitGeo, pitMat);
        pitLine.computeLineDistances();
        scene.add(pitLine);
        lineMeshes.push(pitLine);
    }
}

// ==========================================
// DRILL HOLE CROSS-SECTION VIEWER
// ==========================================
const canvasSection = document.getElementById('canvas-section');
const ctxSec = canvasSection.getContext('2d');

function drawSectionView() {
    const parent = canvasSection.parentElement;
    canvasSection.width = parent.clientWidth;
    canvasSection.height = parent.clientHeight;

    ctxSec.clearRect(0, 0, canvasSection.width, canvasSection.height);

    const angleVal = parseFloat(document.getElementById('section-angle').value);
    
    // Draw cross-section grid
    ctxSec.strokeStyle = 'rgba(39, 53, 79, 0.15)';
    ctxSec.lineWidth = 1;

    // Draw axis lines
    let cx = canvasSection.width / 2;
    let cy = canvasSection.height / 2 - 20;

    // Grid labels
    ctxSec.font = '10px Space Grotesk';
    ctxSec.fillStyle = 'var(--text-secondary)';
    
    // Vertical Z-axis
    for (let depth = -200; depth <= 100; depth += 50) {
        let sy = cy - depth * 1.5; // Z factor
        ctxSec.beginPath();
        ctxSec.moveTo(30, sy);
        ctxSec.lineTo(canvasSection.width - 30, sy);
        ctxSec.stroke();
        ctxSec.fillText(`${depth}m Elev`, 35, sy - 4);
    }

    // Horizontal Section-axis
    for (let dist = -400; dist <= 400; dist += 100) {
        let sx = cx + dist * 0.85;
        ctxSec.beginPath();
        ctxSec.moveTo(sx, 50);
        ctxSec.lineTo(sx, canvasSection.height - 30);
        ctxSec.stroke();
        ctxSec.fillText(`${dist}m`, sx - 15, canvasSection.height - 15);
    }

    // Draw topography line in section view
    ctxSec.beginPath();
    ctxSec.lineWidth = 2.5;
    ctxSec.strokeStyle = 'var(--text-secondary)';
    for (let dx = -450; dx <= 450; dx += 10) {
        let sx = cx + dx * 0.85;
        // Map to relative space based on angle
        let rad = (angleVal * Math.PI) / 180;
        let rx = dx * Math.cos(rad);
        let ry = dx * Math.sin(rad);
        let rz = 20 * Math.sin(rx / 250) * Math.cos(ry / 200) - 10;
        let sy = cy - rz * 1.5;
        if (dx === -450) ctxSec.moveTo(sx, sy);
        else ctxSec.lineTo(sx, sy);
    }
    ctxSec.stroke();

    // Draw projected ore bodies
    Object.keys(ORE_BODIES).forEach(key => {
        let body = ORE_BODIES[key];
        ctxSec.save();
        
        // Project center
        let rad = (angleVal * Math.PI) / 180;
        // Project body center onto the section vector
        let distAlong = body.centerX * Math.cos(rad) + body.centerY * Math.sin(rad);
        
        let sx = cx + distAlong * 0.85;
        let sy = cy - body.centerZ * 1.5;

        // Calculate thickness and dip projection
        let projThickness = body.thickness * 1.5;
        let projWidth = body.width * 0.85;

        ctxSec.beginPath();
        ctxSec.ellipse(sx, sy, projWidth, projThickness, -(body.dip * Math.PI)/180 * Math.sin(rad), 0, Math.PI*2);
        
        let color = 'rgba(255, 69, 0, 0.12)';
        if (key === 'central') color = 'rgba(255, 0, 255, 0.12)';
        if (key === 'sw') color = 'rgba(0, 255, 0, 0.12)';
        
        ctxSec.fillStyle = color;
        ctxSec.fill();
        ctxSec.strokeStyle = color.replace('0.12', '0.5');
        ctxSec.lineWidth = 1;
        ctxSec.stroke();
        
        ctxSec.restore();
    });

    // Draw projected drill holes
    drillHoles.forEach(hole => {
        let rad = (angleVal * Math.PI) / 180;
        let distAlong = hole.relX * Math.cos(rad) + hole.relY * Math.sin(rad);
        let distPerp = -hole.relX * Math.sin(rad) + hole.relY * Math.cos(rad);

        // Only show drill holes close to the section cut (within 70m)
        if (Math.abs(distPerp) > 70) return;

        let collarZ = hole.relZ;
        let sx = cx + distAlong * 0.85;
        let sy = cy - collarZ * 1.5;

        ctxSec.beginPath();
        ctxSec.arc(sx, sy, 4, 0, Math.PI * 2);
        ctxSec.fillStyle = getGradeColor(hole.avgAuEq);
        ctxSec.fill();

        // Draw drill hole trace
        let theta = (hole.azimuth * Math.PI) / 180;
        let phi = (hole.dip * Math.PI) / 180; // dip is negative

        ctxSec.beginPath();
        ctxSec.moveTo(sx, sy);

        let finalDepth = hole.depth;
        let dx = finalDepth * Math.cos(phi) * Math.sin(theta);
        let dy = finalDepth * Math.sin(phi); // downward
        let dz = finalDepth * Math.cos(phi) * Math.cos(theta);

        // Project endpoint along cross section vector
        let endX = hole.relX + dx;
        let endY = hole.relY + dz;
        let endDistAlong = endX * Math.cos(rad) + endY * Math.sin(rad);
        
        let esx = cx + endDistAlong * 0.85;
        let esy = cy - (collarZ + dy) * 1.5;

        ctxSec.lineTo(esx, esy);
        ctxSec.strokeStyle = getGradeColor(hole.avgAuEq);
        ctxSec.lineWidth = 2;
        ctxSec.stroke();

        // Label collar
        ctxSec.font = '8px Space Grotesk';
        ctxSec.fillStyle = 'rgba(240, 244, 248, 0.7)';
        ctxSec.fillText(hole.id, sx + 5, sy - 5);
    });
}

// ==========================================
// PROPERTY INSPECTOR INTERACTION
// ==========================================
const inspectorContent = document.getElementById('inspector-content');

function updateInspector(feature) {
    if (!feature) {
        clearInspector();
        return;
    }

    let isHole = feature.type === "Core Hole";
    let typeTag = isHole ? '<span class="inspector-tag tag-drill">Drill Collar</span>' : '<span class="inspector-tag tag-trench">Trench</span>';
    
    // Absolute Coordinates
    let abs = getAbsoluteCoordinates(feature.relX, feature.relY, feature.relZ);

    let html = `
        <div class="inspector-details">
            ${typeTag}
            <h2 class="inspector-title">${feature.id}</h2>
            <div class="inspector-grid">
                <div class="inspector-box">
                    <span class="inspector-box-label">Zone Block</span>
                    <span class="inspector-box-value">${feature.zone} Body</span>
                </div>
                <div class="inspector-box">
                    <span class="inspector-box-label">Total Depth</span>
                    <span class="inspector-box-value">${feature.depth} m</span>
                </div>
            </div>
            
            <div class="card">
                <h4 style="font-size:0.75rem; color:var(--text-secondary); text-transform:uppercase; margin-bottom:10px;">Relative Coordinates</h4>
                <div class="inspector-grid">
                    <div class="inspector-box">
                        <span class="inspector-box-label">Relative X</span>
                        <span class="inspector-box-value">${feature.relX} m</span>
                    </div>
                    <div class="inspector-box">
                        <span class="inspector-box-label">Relative Y</span>
                        <span class="inspector-box-value">${feature.relY} m</span>
                    </div>
                </div>
            </div>

            <div class="card">
                <h4 style="font-size:0.75rem; color:var(--text-secondary); text-transform:uppercase; margin-bottom:10px;">Ingested Absolute coordinates</h4>
                <div class="inspector-grid">
                    <div class="inspector-box">
                        <span class="inspector-box-label">Easting (UTM-X)</span>
                        <span class="inspector-box-value">${abs.x} m</span>
                    </div>
                    <div class="inspector-box">
                        <span class="inspector-box-label">Northing (UTM-Y)</span>
                        <span class="inspector-box-value">${abs.y} m</span>
                    </div>
                    <div class="inspector-box">
                        <span class="inspector-box-label">Elevation (Z)</span>
                        <span class="inspector-box-value">${abs.z} m</span>
                    </div>
                    <div class="inspector-box">
                        <span class="inspector-box-label">UTM Grid</span>
                        <span class="inspector-box-value" style="font-size:0.75rem;">${tiePoints.zone}</span>
                    </div>
                </div>
            </div>

            <div class="inspector-grade-chart">
                <h4 class="inspector-grade-title">Assay Grades (Mean Calculations)</h4>
                <div class="chart-bar-container">
                    <!-- Au Bar -->
                    <div class="chart-bar-row">
                        <span class="chart-bar-label">Gold (Au)</span>
                        <div class="chart-bar-bg"><div class="chart-bar-fill" style="width:${Math.min(100, (feature.avgAu/2.5)*100)}%; background-color:#FFD700;"></div></div>
                        <span class="chart-bar-val">${feature.avgAu.toFixed(3)} g/t</span>
                    </div>
                    <!-- Cu Bar -->
                    <div class="chart-bar-row">
                        <span class="chart-bar-label">Copper (Cu)</span>
                        <div class="chart-bar-bg"><div class="chart-bar-fill" style="width:${Math.min(100, (feature.avgCu/0.5)*100)}%; background-color:#00e5ff;"></div></div>
                        <span class="chart-bar-val">${feature.avgCu.toFixed(3)}%</span>
                    </div>
                    <!-- Ag Bar -->
                    <div class="chart-bar-row">
                        <span class="chart-bar-label">Silver (Ag)</span>
                        <div class="chart-bar-bg"><div class="chart-bar-fill" style="width:${Math.min(100, (feature.avgAg/120)*100)}%; background-color:#c0c0c0;"></div></div>
                        <span class="chart-bar-val">${feature.avgAg.toFixed(2)} g/t</span>
                    </div>
                    <!-- AuEq Bar -->
                    <div class="chart-bar-row" style="margin-top: 8px; border-top:1px solid rgba(255,255,255,0.05); padding-top:8px;">
                        <span class="chart-bar-label" style="font-weight:600;">AuEq Total</span>
                        <div class="chart-bar-bg"><div class="chart-bar-fill" style="width:${Math.min(100, (feature.avgAuEq/3.0)*100)}%; background-color:${getGradeColor(feature.avgAuEq)};"></div></div>
                        <span class="chart-bar-val" style="font-weight:600; color:${getGradeColor(feature.avgAuEq)};">${feature.avgAuEq.toFixed(3)} g/t</span>
                    </div>
                </div>
                <div style="font-size:0.75rem; color:var(--text-secondary); text-align:right; margin-top:8px;">
                    Classification: <span style="font-weight:600; color:${getGradeColor(feature.avgAuEq)};">${getGradeLabel(feature.avgAuEq)}</span>
                </div>
            </div>
        </div>
    `;
    inspectorContent.innerHTML = html;
}

function clearInspector() {
    inspectorContent.innerHTML = `
        <div class="empty-inspector">
            <i class="fa-solid fa-radar fa-3x pulse-icon"></i>
            <p>Select or hover a drill collar, trench, or block to inspect physical dimensions, grades, and survey metrics.</p>
        </div>
    `;
}

// ==========================================
// BOTTOM TABLE MANAGEMENT
// ==========================================
function updateTable() {
    const tbody = document.getElementById('table-body');
    tbody.innerHTML = '';

    // Merge collars and trenches
    const allFeatures = [...drillHoles, ...trenches];

    allFeatures.forEach(feature => {
        let abs = getAbsoluteCoordinates(feature.relX, feature.relY, feature.relZ || 0);
        
        let tr = document.createElement('tr');
        tr.id = `row-${feature.id}`;
        
        // Add click event to row
        tr.addEventListener('click', () => {
            selectedFeature = feature;
            updateInspector(feature);
            highlightTableRow(feature.id);
            // Center map 2D if in 2D tab
            if (activeTab === '2d-map') {
                panX = canvas2d.width / 2 - feature.relX * zoom;
                panY = canvas2d.height / 2 + feature.relY * zoom;
                draw2DMap();
            }
        });

        tr.innerHTML = `
            <td style="font-weight:600; color:var(--accent);">${feature.id}</td>
            <td>${feature.type}</td>
            <td>${feature.zone}</td>
            <td>${feature.relX}</td>
            <td>${feature.relY}</td>
            <td class="utm-val">${abs.x}</td>
            <td class="utm-val">${abs.y}</td>
            <td class="utm-val">${abs.z}</td>
            <td>${feature.depth}</td>
            <td>${feature.avgAu.toFixed(3)}</td>
            <td>${feature.avgCu.toFixed(3)}</td>
            <td>${feature.avgAg.toFixed(2)}</td>
            <td style="font-weight:600; color:${getGradeColor(feature.avgAuEq)};">${feature.avgAuEq.toFixed(3)}</td>
        `;
        tbody.appendChild(tr);
    });
}

function highlightTableRow(id) {
    clearTableHighlights();
    const row = document.getElementById(`row-${id}`);
    if (row) {
        row.classList.add('highlight-row');
        row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function clearTableHighlights() {
    const rows = document.querySelectorAll('#table-body tr');
    rows.forEach(r => r.classList.remove('highlight-row'));
}

// ==========================================
// CONTROL INTERFACES & TAB BINDING
// ==========================================
function bindControls() {
    // Tabs switcher
    const tabButtons = document.querySelectorAll('.view-tab');
    const viewports = document.querySelectorAll('.viewport');

    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            tabButtons.forEach(b => b.classList.remove('active'));
            viewports.forEach(v => v.classList.remove('active'));

            btn.classList.add('active');
            activeTab = btn.getAttribute('data-view');
            
            const activeViewport = document.getElementById(`viewport-${activeTab.split('-')[0]}`);
            if (activeViewport) activeViewport.classList.add('active');

            if (activeTab === '2d-map') {
                draw2DMap();
            } else if (activeTab === '3d-blocks') {
                init3DScene();
            } else if (activeTab === 'section-view') {
                drawSectionView();
            }
        });
    });

    // Checkboxes layer triggers
    const layerCheckboxes = [
        'layer-fault', 'layer-vector', 'layer-bodies', 
        'layer-collars', 'layer-trenches', 'layer-blocks',
        'layer-pit-3yr', 'layer-pit-lom'
    ];
    layerCheckboxes.forEach(id => {
        document.getElementById(id).addEventListener('change', () => {
            if (activeTab === '2d-map') draw2DMap();
            else if (activeTab === '3d-blocks') build3DModel();
        });
    });

    // Grade Cutoff slider
    const cutoffSlider = document.getElementById('cutoff-slider');
    const cutoffVal = document.getElementById('cutoff-val');
    cutoffSlider.addEventListener('input', (e) => {
        cutoffThreshold = parseFloat(e.target.value);
        cutoffVal.textContent = `${cutoffThreshold.toFixed(2)} g/t`;
        calculateReservesAndEconomics();
        if (activeTab === '2d-map') draw2DMap();
        else if (activeTab === '3d-blocks') build3DModel();
    });

    // Depth Clipping slider
    const clipSlider = document.getElementById('clip-slider');
    const clipVal = document.getElementById('clip-val');
    clipSlider.addEventListener('input', (e) => {
        depthClipLimit = parseFloat(e.target.value);
        clipVal.textContent = `${depthClipLimit} m`;
        calculateReservesAndEconomics();
        if (activeTab === '2d-map') draw2DMap();
        else if (activeTab === '3d-blocks') build3DModel();
    });

    // Helper to refresh current active view
    function refreshActiveView() {
        if (activeTab === '2d-map') draw2DMap();
        else if (activeTab === '3d-blocks') build3DModel();
        else if (activeTab === 'section-view') drawSectionView();
    }

    // Geological Audit Controls
    const centralThicknessRadios = document.querySelectorAll('input[name="central-thickness-type"]');
    const trueThicknessControl = document.getElementById('true-thickness-control');
    const trueThicknessSlider = document.getElementById('true-thickness-slider');
    const trueThicknessVal = document.getElementById('true-thickness-val');

    centralThicknessRadios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            centralThicknessMode = e.target.value;
            if (centralThicknessMode === 'true') {
                trueThicknessControl.style.display = 'block';
            } else {
                trueThicknessControl.style.display = 'none';
            }
            generateDataset();
            refreshActiveView();
        });
    });

    trueThicknessSlider.addEventListener('input', (e) => {
        centralTrueThickness = parseFloat(e.target.value);
        trueThicknessVal.textContent = `${centralTrueThickness.toFixed(1)} m`;
        generateDataset();
        refreshActiveView();
    });

    const swCircuitRadios = document.querySelectorAll('input[name="sw-circuit-type"]');
    swCircuitRadios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            swCircuitMode = e.target.value;
            calculateReservesAndEconomics();
            refreshActiveView();
        });
    });

    // Target layers triggers
    const targetCheckboxes = ['layer-target-1', 'layer-target-2'];
    targetCheckboxes.forEach(id => {
        document.getElementById(id).addEventListener('change', () => {
            if (activeTab === '2d-map') draw2DMap();
            else if (activeTab === '3d-blocks') build3DModel();
        });
    });

    // Section view dropdown slice trigger
    document.getElementById('section-angle').addEventListener('change', () => {
        if (activeTab === 'section-view') drawSectionView();
    });

    // Run Transformation button
    document.getElementById('btn-transform').addEventListener('click', () => {
        tiePoints.zone = document.getElementById('utm-zone').value;
        tiePoints.easting = parseFloat(document.getElementById('origin-easting').value) || 0;
        tiePoints.northing = parseFloat(document.getElementById('origin-northing').value) || 0;
        tiePoints.elevation = parseFloat(document.getElementById('origin-elevation').value) || 0;

        // Recalculate
        updateTable();
        if (activeTab === '2d-map') draw2DMap();
        else if (activeTab === '3d-blocks') build3DModel();
        if (selectedFeature) updateInspector(selectedFeature);

        // Flash table cell values to show calculation happened
        const cells = document.querySelectorAll('.utm-val');
        cells.forEach(c => {
            c.style.color = 'var(--success)';
            setTimeout(() => { c.style.color = ''; }, 1000);
        });
    });

    // PNG Export button
    document.getElementById('btn-export-png').addEventListener('click', () => {
        exportPNG();
    });

    // CSV Export button
    document.getElementById('btn-export-csv').addEventListener('click', () => {
        exportCSV();
    });

    // Reset dataset
    document.getElementById('btn-load-sample').addEventListener('click', () => {
        // Reset states
        centralThicknessMode = 'apparent';
        centralTrueThickness = 6.5;
        swCircuitMode = 'flotation';
        
        // Reset UI controls
        document.querySelector('input[name="central-thickness-type"][value="apparent"]').checked = true;
        document.querySelector('input[name="sw-circuit-type"][value="flotation"]').checked = true;
        document.getElementById('true-thickness-control').style.display = 'none';
        document.getElementById('true-thickness-slider').value = 6.5;
        document.getElementById('true-thickness-val').textContent = "6.5 m";

        generateDataset();
        updateTable();
        if (activeTab === '2d-map') draw2DMap();
        else if (activeTab === '3d-blocks') build3DModel();
        clearInspector();
    });
}

// ==========================================
// PNG EXPORT FUNCTION
// ==========================================
function exportPNG() {
    let link = document.createElement("a");
    link.download = "final_georeferenced_grade_map.png";
    
    if (activeTab === '2d-map') {
        link.href = canvas2d.toDataURL("image/png");
    } else if (activeTab === 'section-view') {
        link.href = canvasSection.toDataURL("image/png");
    } else if (activeTab === '3d-blocks') {
        if (renderer) {
            renderer.render(scene, camera);
            link.href = renderer.domElement.toDataURL("image/png");
        } else {
            alert("WebGL renderer not initialized. Open the 3D tab first.");
            return;
        }
    }
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// ==========================================
// CSV EXPORT FUNCTION
// ==========================================
function exportCSV() {
    const allFeatures = [...drillHoles, ...trenches];
    let csvContent = "data:text/csv;charset=utf-8,";
    
    // Header
    csvContent += "Feature_ID,Feature_Type,Zone_Block,Relative_X,Relative_Y,Relative_Z,UTM_Easting_X,UTM_Northing_Y,Elevation_Z,Total_Depth_m,Au_g_t,Cu_pct,Ag_g_t,AuEq_g_t\r\n";

    allFeatures.forEach(f => {
        let abs = getAbsoluteCoordinates(f.relX, f.relY, f.relZ || 0);
        let row = [
            f.id,
            f.type,
            f.zone,
            f.relX,
            f.relY,
            f.relZ || 0,
            abs.x,
            abs.y,
            abs.z,
            f.depth,
            f.avgAu.toFixed(3),
            f.avgCu.toFixed(3),
            f.avgAg.toFixed(2),
            f.avgAuEq.toFixed(3)
        ].join(",");
        csvContent += row + "\r\n";
    });

    // Trigger download
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `gold_copper_deposit_coordinates_${tiePoints.zone.replace(/[\/\s]/g, '_')}.csv`);
    document.body.appendChild(link); // Required for FF
    link.click();
    document.body.removeChild(link);
}

// ==========================================
// APP INITIALIZATION ENTRY POINT
// ==========================================
window.addEventListener('DOMContentLoaded', () => {
    generateDataset();
    init2DCanvas();
    updateTable();
    bindControls();
    
    // Initial draw
    draw2DMap();
});

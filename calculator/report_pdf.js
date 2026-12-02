(function (root) {
  "use strict";

  const core = root.G25Core || (typeof module !== "undefined" && module.exports ? require("./core.js") : null);
  const k12b = root.G25K12B || (typeof module !== "undefined" && module.exports ? require("./k12b.js") : null);
  const healthData = root.G25_HEALTH_DATA ||
    (typeof module !== "undefined" && module.exports ? require("./health_data.js") : null);
  const healthApi = root.G25Health ||
    (typeof module !== "undefined" && module.exports ? require("./health.js") : null);
  const PAGE = { width: 595, height: 842, margin: 44, bottom: 48 };

  function formatRow(sample, model, values) {
    return values ? `${sample}_${model},${values.map((value) => (value * 100).toFixed(4)).join(",")}` :
      `${model} result unavailable.`;
  }

  function formatFit(fit) {
    return `${fit.distance.toFixed(3)} · ${[...fit.parts].sort((a, b) => b.weight - a.weight).map((part) =>
      `${(part.weight * 100).toFixed(1)}% ${part.label.replaceAll("_", " ")}`).join(" + ")}`;
  }

  function oracleEntries(values, period, sets) {
    const entries = [];
    for (const [heading, id, calculate, count] of sets) {
      const rows = k12b.referenceRows(id, period);
      if (!rows.length) continue;
      entries.push({ type: "subheading", text: heading });
      const fits = calculate === k12b.twoWayCross
        ? k12b.twoWayCross(values, k12b.referenceRows(id, "modern"),
          k12b.referenceRows(id, "ancient"), count)
        : calculate(values, rows, count);
      entries.push(...fits.map((fit, index) => {
        const name = (fit.other ? `${(fit.weight * 100).toFixed(1)}% ${fit.name} + ${((1 - fit.weight) * 100).toFixed(1)}% ${fit.other}` : fit.name)
          .replaceAll("_", " ");
        return { type: "line", text: `${index + 1}. ${fit.distance.toFixed(3)} · ${name}`,
          oracleRank: index + 1, oracleDistance: fit.distance, oracleName: name };
      }));
      if (!fits.length && (calculate === k12b.twoWay || calculate === k12b.twoWay50 || calculate === k12b.twoWayCross))
        entries.push({ type: "line", text: "No fit below distance 4." });
    }
    return entries;
  }

  function healthEntries(health) {
    if (!health) return [{ type: "line", text: "Health results unavailable." }];
    const matches = new Map((health.matches || []).map((item) => [item.id, item]));
    const entries = [];
    for (const [category, heading] of Object.entries(healthData.categories)) {
      const cards = [];
      if (category === healthData.bloodType.category) {
        for (const item of health.bloodType?.observed || []) {
          const marker = healthData.bloodType.markerDetails[item.id];
          if (!marker || !Number.isInteger(item.alleleCount) || item.alleleCount < 0 || item.alleleCount > 2) continue;
          cards.push({ type: "health", title: `${marker.title} · ${item.id} · ${item.genotype}`,
            definition: marker.definition, meaning: healthData.bloodType.alleleMeanings[marker.allele][item.alleleCount],
            flag: "plain" });
        }
        if (health.bloodType?.abo) cards.push({ type: "health", title: healthData.bloodType.title,
          definition: healthData.bloodType.definition,
          meaning: healthData.bloodType.meaning.replace("{abo}", health.bloodType.abo) +
            ` Muhtemel alel çifti: ${health.bloodType.diplotype || health.bloodType.abo}.`, flag: "plain" });
      } else {
        for (const marker of healthData.variants.filter((item) => item.category === category)) {
          const match = matches.get(marker.id);
          if (!match) continue;
          cards.push({ type: "health", title: `${marker.title} · ${marker.id} · ${match.genotype}`,
            definition: marker.definition, meaning: match.meaning,
            flag: healthApi.cardTone(match.flag, marker.genotypes) });
        }
      }
      if (cards.length) entries.push({ type: "subheading", text: `${heading} · ${cards.length}` }, ...cards);
    }
    return entries.length ? entries : [{ type: "line", text: "No matching Health markers were found." }];
  }

  function buildReport({ sample, results, g25, analysisValues, g25Label = `${sample}_simulated_scaled`, health,
    references = [], analysisFits = null, referenceLabel = "Global references", includeG25 = true,
    g25Profiles = null }) {
    const sections = [];
    const profiles = Array.isArray(g25Profiles) && g25Profiles.length ? g25Profiles :
      [{ label: g25Label, values: g25, analysisValues, analysisFits }];
    const k12Values = results.k12b?.fit?.proportions;
    const k36Values = results.k36?.fit?.proportions;
    sections.push({ title: "K12b row", entries: [{ type: "row", text: formatRow(sample, "K12b", k12Values) }] });
    sections.push({ title: "K36 row", entries: [{ type: "row", text: formatRow(sample, "K36", k36Values) }] });
    if (includeG25) sections.push({ title: profiles.length > 1 ? "G25 rows" : "G25 row",
      entries: profiles.map((profile) => ({ type: "row", text: profile.values
        ? `${profile.label},${profile.values.map((value) => value.toFixed(6)).join(",")}` :
          "Simulated G25 result unavailable." })) });
    sections.push({ title: "K12b Chart", entries: k12Values
      ? [{ type: "bars", values: k12Values.map((value) => value * 100) }]
      : [{ type: "line", text: "K12b result unavailable." }] });
    if (k12Values) {
      const values = k12Values.map((value) => value * 100);
      const { eastEurasian, medievalTurkic } = k12b.summarizeProfile(values);
      const modernSets = k12b.oracleSets("modern");
      sections.push({ title: "K12b Oracle · Modern", pageBreakBefore: true, entries: [
        { type: "line", text: `East Eurasian component sum: ${eastEurasian.toFixed(2)}%` },
        { type: "line", text: `Medieval Turkic: ${medievalTurkic}%` },
        ...oracleEntries(values, "modern", modernSets.filter(([, , calculate]) => calculate === k12b.nearest)),
      ] });
      sections.push({ title: "K12b Oracle · Modern two-population fits", pageBreakBefore: true,
        entries: oracleEntries(values, "modern", modernSets.filter(([, , calculate]) =>
          calculate === k12b.twoWay || calculate === k12b.twoWay50)) });
      sections.push({ title: "K12b Oracle · Ancient", pageBreakBefore: true,
        entries: oracleEntries(values, "ancient", [
          ["Closest populations", "yakinlik1", k12b.nearest],
          ["Two-population fits", "ikili1", k12b.twoWay],
        ]) });
      sections.push({ title: "K12b Oracle · All (Modern + Ancient)", pageBreakBefore: true,
        entries: oracleEntries(values, "all", [
          ["Closest populations", "yakinlik1", k12b.nearest],
          ["Modern + ancient fits", "ikili1", k12b.twoWayCross, 10],
        ]) });
    } else {
      for (const title of ["K12b Oracle · Modern", "K12b Oracle · Modern two-population fits",
        "K12b Oracle · Ancient", "K12b Oracle · All (Modern + Ancient)"]) {
        sections.push({ title, pageBreakBefore: true,
          entries: [{ type: "line", text: "K12b result unavailable." }] });
      }
    }
    if (includeG25) {
      for (const profile of profiles) {
        const target = profile.values ? { label: profile.label,
          values: profile.analysisValues || profile.values } : null;
        const prefix = profiles.length > 1 ? `Analysis · ${profile.method} · ` : "Analysis · ";
        for (const period of ["modern", "ancient"]) {
          const title = `${prefix}Closest 10 ${period}`;
          const rows = references.filter((row) => row[0] === period);
          const nearest = target ? core.nearestMatches(target, core.excludeTargetReferences(rows, [target]), 10) : [];
          sections.push({ title, pageBreakBefore: period === "modern", entries: [
            { type: "line", text: `Reference set: ${referenceLabel}` },
            ...(nearest.length ? nearest.map((match, index) => ({ type: "line",
              text: `${index + 1}. ${match.distance.toFixed(3)} · ${match.label.replaceAll("_", " ")}`,
              g25Distance: match.distance, g25Rank: index + 1 })) :
              [{ type: "line", text: target ? `No ${period} references available.` : "Simulated G25 result unavailable." }]),
          ] });
        }
        for (const [title, key] of [
          [`${prefix}Two-way fits · Modern`, "relaxedModern"],
          [`${prefix}Two-way fits · Ancient`, "relaxedAncient"],
          [`${prefix}Strict two-way fits · Modern`, "strictModern"],
        ]) {
          const fits = profile.analysisFits?.[key] || [];
          sections.push({ title, pageBreakBefore: key === "relaxedAncient", entries: fits.length
            ? fits.slice(0, 10).map((fit, index) => ({ type: "line", text: `${index + 1}. ${formatFit(fit)}`,
              g25Distance: fit.distance, g25Rank: index + 1 }))
            : [{ type: "line", text: target ? "No eligible two-way fit was found." : "Simulated G25 result unavailable." }] });
        }
      }
    }
    sections.push({ title: "Health", pageBreakBefore: true, entries: healthEntries(health) });
    return { sample, sections };
  }

  function buildAnalyseReport({ target, references = [], analysisFits = null,
    referenceLabel = "Global references" }) {
    const full = buildReport({ sample: target.label, results: {}, g25: target.values,
      g25Label: target.label, health: null, references, analysisFits, referenceLabel });
    const sections = full.sections.filter((section) => section.title.startsWith("Analysis ·"))
      .map((section, index) => index === 0 ? { ...section, pageBreakBefore: false } : section);
    return { sample: target.label, title: "Analyse report", sections };
  }

  function buildCompareReport({ a, b, references = [], remainingReferences = references,
    referenceLabel = "Global references", metricLimit = 10 }) {
    const prepared = core.prepareMatches(a, b, references);
    const ranked = core.rankMatches(prepared, 10, metricLimit, 10, true);
    const label = (value) => value.replaceAll("_", " ");
    const closestRows = (rows, key) => rows.map((row, index) => ({
      label: `${index + 1}. ${label(row.label)}${row.category === "target" ? " (other input)" : ""}`,
      fields: [{ label: "Distance", value: row[key], distance: true }],
    }));
    const pool = core.excludeTargetReferences(remainingReferences, [a, b]);
    const remainingRows = (target, source, sourceName) => !pool.length ? [] : core.visibleRemainingAdmixture(
      core.summarizeRemainingAdmixture(core.remainingAdmixture(target, source, pool, 5),
        target, source, pool), pool, [a, b]).map((fit) => ({
        label: `${fit.percent}% ${sourceName} + ${fit.remainingPercent}% ${label(fit.best.label)}`,
        fields: [{ label: "Fit", value: fit.best.distance, distance: true }],
      }));
    const d3Rows = (rows) => rows.map((row, index) => ({ label: `${index + 1}. ${label(row.label)}`,
      fields: [{ label: "AC", value: row.ac, distance: true },
        { label: "BC", value: row.bc, distance: true }, { label: "D3", value: row.d3 }],
    }));
    return { sample: `A: ${a.label} · B: ${b.label}`, title: "Compare report", sections: [
      { title: "Compare · Closest 10", entries: [
        { type: "line", text: `Reference set: ${referenceLabel}` },
        { type: "line", text: `A–B distance: ${prepared.between.toFixed(3)}` },
        { type: "comparisonColumns", columns: [
          { heading: `A: ${label(a.label)}`, rows: closestRows(ranked.actual, "ac") },
          { heading: `B: ${label(b.label)}`, rows: closestRows(ranked.calculated, "bc") },
        ] },
      ] },
      { title: "Compare · Best fitting remaining · 5% steps", pageBreakBefore: true, entries: [
        { type: "comparisonColumns", columns: [
          { heading: "A ≈ % B + remainder", rows: remainingRows(a, b, "B") },
          { heading: "B ≈ % A + remainder", rows: remainingRows(b, a, "A") },
        ] },
      ] },
      { title: "Compare · D3", pageBreakBefore: true, entries: [
        { type: "line", text: `AC and BC distance limit: ${metricLimit.toFixed(3)} · A–B: ${prepared.between.toFixed(3)}` },
        { type: "line", text: "D3 = (AC − BC) / (AC + BC). Negative values favour A; positive values favour B." },
        { type: "comparisonColumns", columns: [
          { heading: "Smallest D3", rows: d3Rows(ranked.smallestD3) },
          { heading: "Largest D3", rows: d3Rows(ranked.largestD3) },
        ] },
      ] },
    ] };
  }

  function createPdf(report, document = root.document) {
    if (!document?.createElement) throw new Error("PDF export needs a browser canvas.");
    const images = [], selectableRows = [];
    let canvas, ctx, y;
    function finishPage() {
      if (!canvas) return;
      ctx.fillStyle = "#8495a4";
      ctx.font = "10px Arial, sans-serif";
      ctx.fillText(`Page ${images.length + 1}`, PAGE.width - PAGE.margin - 42, PAGE.height - 23);
      const data = atob(canvas.toDataURL("image/jpeg", 0.88).split(",")[1]);
      images.push(Uint8Array.from(data, (char) => char.charCodeAt(0)));
      canvas = null;
    }
    function page() {
      finishPage();
      canvas = document.createElement("canvas");
      canvas.width = PAGE.width * 2;
      canvas.height = PAGE.height * 2;
      ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("This browser cannot render PDF pages.");
      ctx.scale(2, 2);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, PAGE.width, PAGE.height);
      ctx.fillStyle = "#14243b";
      ctx.font = "bold 13px Arial, sans-serif";
      ctx.fillText(`G25 Family Calculator · ${report.title || "Raw DNA report"}`, PAGE.margin, 39);
      ctx.fillStyle = "#526c7e";
      ctx.font = "10px Arial, sans-serif";
      ctx.fillText(report.sample, PAGE.margin, 56, PAGE.width - 2 * PAGE.margin);
      ctx.strokeStyle = "#dce4eb";
      ctx.beginPath(); ctx.moveTo(PAGE.margin, 66); ctx.lineTo(PAGE.width - PAGE.margin, 66); ctx.stroke();
      y = 84;
      selectableRows.push([]);
    }
    function ensure(height) { if (y + height > PAGE.height - PAGE.bottom) page(); }
    function wrap(text, width) {
      const lines = [];
      let line = "";
      for (const token of String(text).match(/[^,\s]+,?|,|\s+/g) || []) {
        if (/^\s+$/.test(token)) { if (line) line += " "; continue; }
        if (line && ctx.measureText(line + token).width > width) {
          lines.push(line.trimEnd()); line = "";
        }
        for (const char of token) {
          if (line && ctx.measureText(line + char).width > width) { lines.push(line); line = ""; }
          line += char;
        }
      }
      if (line.trim()) lines.push(line.trimEnd());
      return lines.length ? lines : [""];
    }
    function text(value, size = 10, bold = false, color = "#243d51", indent = 0, gap = 2,
      selectable = false) {
      ctx.font = `${bold ? "bold " : ""}${size}px Arial, sans-serif`;
      const lines = wrap(value, PAGE.width - 2 * PAGE.margin - indent);
      const height = size + 5;
      if (selectable) ensure(lines.length * height + gap);
      const selection = selectable ? { text: value, lines: [] } : null;
      for (const line of lines) {
        ensure(height);
        ctx.font = `${bold ? "bold " : ""}${size}px Arial, sans-serif`;
        ctx.fillStyle = color;
        ctx.fillText(line, PAGE.margin + indent, y + size);
        if (selection) selection.lines.push({ text: line, x: PAGE.margin + indent,
          y: PAGE.height - y - size, size });
        y += height;
      }
      if (selection) selectableRows.at(-1).push(selection);
      y += gap;
    }
    function drawHealth(item) {
      const palette = {
        positive: { border: "#a9d9bb", background: "#edf8f0" },
        "neutral-three": { border: "#efd17e", background: "#fff8df" },
        negative: { border: "#e6afa9", background: "#fff0ee" },
        plain: { border: "#dce4eb", background: "#fff" },
      }[item.flag];
      ctx.font = "bold 10px Arial, sans-serif";
      const titleLines = wrap(item.title, PAGE.width - 2 * PAGE.margin - 22);
      ctx.font = "9px Arial, sans-serif";
      const definitionLines = wrap(`Tanım: ${item.definition}`, PAGE.width - 2 * PAGE.margin - 22);
      const meaningLines = wrap(`Fenotip yorumu: ${item.meaning}`, PAGE.width - 2 * PAGE.margin - 22);
      const height = 15 + titleLines.length * 15 + (definitionLines.length + meaningLines.length) * 14;
      ensure(height + 8);
      const width = PAGE.width - 2 * PAGE.margin;
      ctx.fillStyle = palette.border; ctx.fillRect(PAGE.margin, y, width, height);
      ctx.fillStyle = palette.background; ctx.fillRect(PAGE.margin + 1, y + 1, width - 2, height - 2);
      y += 7;
      text(item.title, 10, true, "#14243b", 13, 0);
      text(`Tanım: ${item.definition}`, 9, false, "#526c7e", 13, 0);
      text(`Fenotip yorumu: ${item.meaning}`, 9, false, "#365a72", 13, 0);
      y += 8;
    }
    function drawOracleLine(item) {
      const rank = `${item.oracleRank}. `;
      const distance = item.oracleDistance.toFixed(3);
      const suffix = " · ";
      ctx.font = "9.5px Arial, sans-serif";
      const rankWidth = ctx.measureText(rank).width;
      const distanceWidth = ctx.measureText(distance).width;
      const nameOffset = rankWidth + distanceWidth + ctx.measureText(suffix).width;
      const lines = wrap(item.oracleName, PAGE.width - 2 * PAGE.margin - nameOffset);
      ensure(lines.length * 14 + 1);
      for (let index = 0; index < lines.length; index++) {
        ctx.font = "9.5px Arial, sans-serif";
        if (index === 0) {
          ctx.fillStyle = "#243d51";
          ctx.fillText(rank, PAGE.margin, y + 9.5);
          ctx.fillStyle = k12b.distanceColor(item.oracleDistance);
          ctx.fillText(distance, PAGE.margin + rankWidth, y + 9.5);
          ctx.fillStyle = "#243d51";
          ctx.fillText(suffix, PAGE.margin + rankWidth + distanceWidth, y + 9.5);
        }
        ctx.fillStyle = "#243d51";
        ctx.fillText(lines[index], PAGE.margin + nameOffset, y + 9.5);
        y += 14;
      }
      y += 1;
    }
    function drawG25Line(item, size) {
      ctx.font = `${size}px Arial, sans-serif`;
      const lines = wrap(item.text, PAGE.width - 2 * PAGE.margin);
      ensure(lines.length * (size + 5));
      const rank = `${item.g25Rank}. `;
      const number = item.g25Distance.toFixed(3);
      for (const [index, line] of lines.entries()) {
        ctx.font = `${size}px Arial, sans-serif`;
        if (index === 0) {
          const rankWidth = ctx.measureText(rank).width;
          const numberWidth = ctx.measureText(number).width;
          ctx.fillStyle = "#243d51";
          ctx.fillText(rank, PAGE.margin, y + size);
          ctx.fillStyle = core.g25DistanceColor(item.g25Distance);
          ctx.fillText(number, PAGE.margin + rankWidth, y + size);
          ctx.fillStyle = "#243d51";
          ctx.fillText(line.slice(rank.length + number.length), PAGE.margin + rankWidth + numberWidth,
            y + size);
        } else {
          ctx.fillStyle = "#243d51";
          ctx.fillText(line, PAGE.margin, y + size);
        }
        y += size + 5;
      }
    }
    function drawComparisonColumns(item) {
      const width = (PAGE.width - 2 * PAGE.margin - 20) / 2;
      let size = 8;
      const layout = () => item.columns.map((column) => {
        ctx.font = `${size}px Arial, sans-serif`;
        const heading = wrap(column.heading, width);
        const rows = (column.rows.length ? column.rows : [{ label: "No matching populations.", fields: [] }])
          .map((row) => ({ ...row, lines: wrap(row.label, width) }));
        return { heading, rows, height: heading.length * (size + 4) + 9 + rows.reduce((sum, row) =>
          sum + (row.lines.length + (row.fields.length ? 1 : 0)) * (size + 3) + 5, 0) };
      });
      let columns = layout();
      while (size > 5 && columns.some((column) => column.height > PAGE.height - PAGE.bottom - y)) {
        size -= 0.5;
        columns = layout();
      }
      ensure(Math.max(...columns.map((column) => column.height)));
      const top = y;
      let bottom = top;
      columns.forEach((column, index) => {
        const x = PAGE.margin + index * (width + 20);
        let position = top;
        ctx.font = `bold ${size}px Arial, sans-serif`;
        ctx.fillStyle = "#176e8d";
        for (const line of column.heading) {
          ctx.fillText(line, x, position + size);
          position += size + 4;
        }
        position += 9;
        for (const row of column.rows) {
          ctx.font = `${size}px Arial, sans-serif`;
          ctx.fillStyle = "#243d51";
          for (const line of row.lines) {
            ctx.fillText(line, x, position + size);
            position += size + 3;
          }
          let fieldX = x;
          for (const field of row.fields) {
            const prefix = `${field.label}: `;
            ctx.fillStyle = "#526c7e";
            ctx.fillText(prefix, fieldX, position + size);
            fieldX += ctx.measureText(prefix).width;
            const number = field.value.toFixed(3);
            ctx.fillStyle = field.distance ? core.g25DistanceColor(field.value) : "#243d51";
            ctx.fillText(number, fieldX, position + size);
            fieldX += ctx.measureText(number + "   ").width;
          }
          if (row.fields.length) position += size + 3;
          position += 5;
        }
        bottom = Math.max(bottom, position);
      });
      y = bottom;
    }
    page();
    for (const section of report.sections) {
      if (section.pageBreakBefore) page();
      ensure(35);
      y += 8;
      const analysisSection = section.title.startsWith("Analysis ·");
      text(section.title, analysisSection ? 14 : 15, true, "#14243b", 0, analysisSection ? 5 : 7);
      for (const item of section.entries) {
        if (item.type === "subheading") { y += 5; text(item.text, 11, true, "#176e8d", 0, 4); }
        else if (item.type === "row") text(item.text, 9, false, "#173c50", 0, 4, true);
        else if (item.type === "line" && Number.isFinite(item.oracleDistance)) drawOracleLine(item);
        else if (item.type === "line" && Number.isFinite(item.g25Distance))
          drawG25Line(item, analysisSection ? 8.5 : 9.5);
        else if (item.type === "line") text(item.text, analysisSection ? 8.5 : 9.5,
          false, "#243d51", 0, analysisSection ? 0 : 1);
        else if (item.type === "health") drawHealth(item);
        else if (item.type === "comparisonColumns") drawComparisonColumns(item);
        else if (item.type === "bars") {
          const max = Math.max(1, ...item.values);
          for (let i = 0; i < item.values.length; i++) {
            ensure(21);
            ctx.font = "9px Arial, sans-serif";
            ctx.fillStyle = "#243d51";
            ctx.fillText(k12b.labels[i].replaceAll("_", " "), PAGE.margin, y + 11);
            ctx.fillStyle = "#edf2f5"; ctx.fillRect(PAGE.margin + 157, y + 2, 266, 12);
            ctx.fillStyle = k12b.colors[i];
            ctx.fillRect(PAGE.margin + 157, y + 2, 266 * item.values[i] / max, 12);
            ctx.fillStyle = "#243d51";
            ctx.fillText(`${item.values[i].toFixed(2)}%`, PAGE.width - PAGE.margin - 74, y + 11);
            y += 21;
          }
        }
      }
    }
    finishPage();
    const encoder = new TextEncoder();
    const encode = (value) => encoder.encode(value);
    const actualText = (value) => {
      let hex = "FEFF";
      for (let index = 0; index < value.length; index++) {
        hex += value.charCodeAt(index).toString(16).padStart(4, "0");
      }
      return hex;
    };
    const pdfAscii = (value) => String(value).replace(/[^\x20-\x7E]/g, "?")
      .replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
    const objects = [null, null, null];
    const kids = [];
    for (let index = 0; index < images.length; index++) {
      const pageId = objects.length, contentId = pageId + 1, imageId = pageId + 2;
      kids.push(`${pageId} 0 R`);
      objects.push([encode(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /XObject << /Im1 ${imageId} 0 R >> /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${contentId} 0 R >>`)]);
      let content = `q ${PAGE.width} 0 0 ${PAGE.height} 0 0 cm /Im1 Do Q\n`;
      for (const row of selectableRows[index]) {
        content += `/Span << /ActualText <${actualText(row.text)}> >> BDC\n`;
        for (const line of row.lines) {
          content += `BT /F1 ${line.size} Tf 3 Tr 1 0 0 1 ${line.x} ${line.y} Tm (${pdfAscii(line.text)}) Tj ET\n`;
        }
        content += "EMC\n";
      }
      const commands = encode(content);
      objects.push([encode(`<< /Length ${commands.length} >>\nstream\n`), commands, encode("\nendstream")]);
      objects.push([encode(`<< /Type /XObject /Subtype /Image /Width ${PAGE.width * 2} /Height ${PAGE.height * 2} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${images[index].length} >>\nstream\n`), images[index], encode("\nendstream")]);
    }
    objects[1] = [encode("<< /Type /Catalog /Pages 2 0 R >>")];
    objects[2] = [encode(`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`)];
    const chunks = [], offsets = [0];
    let length = 0;
    function add(bytes) { chunks.push(bytes); length += bytes.length; }
    add(encode("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"));
    for (let id = 1; id < objects.length; id++) {
      offsets[id] = length;
      add(encode(`${id} 0 obj\n`));
      for (const part of objects[id]) add(part);
      add(encode("\nendobj\n"));
    }
    const xref = length;
    add(encode(`xref\n0 ${objects.length}\n0000000000 65535 f \n`));
    for (let id = 1; id < objects.length; id++) add(encode(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`));
    add(encode(`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    return new Blob(chunks, { type: "application/pdf" });
  }

  const api = { buildReport, buildAnalyseReport, buildCompareReport, createPdf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.G25ReportPdf = api;
})(typeof window === "undefined" ? globalThis : window);

(function () {
  const state = {
    user: null,
    lessonId: null,
    sections: [],
    lessonLoaded: false
  };

  // Bloom's Taxonomy canonical levels and weights
  const BLOOM_LEVELS = ["remember", "understand", "apply", "analyze", "evaluate", "create"];
  const BLOOM_WEIGHT = {
    remember: 0.8,
    understand: 1.0,
    apply: 1.3,
    analyze: 1.6,
    evaluate: 1.8,
    create: 2.0
  };

  function normalizeBloom(raw) {
    if (!raw) return "remember";
    const key = String(raw || "").trim().toLowerCase();
    return BLOOM_LEVELS.indexOf(key) >= 0 ? key : "remember";
  }

  function getBloomGuidance(level) {
    const l = normalizeBloom(level);
    switch (l) {
      case "remember":
        return "Short fact or definition. Give one quick example or a bullet point.";
      case "understand":
        return "Explain the idea with a labeled example and 1–2 quick checks.";
      case "apply":
        return "Hands-on practice: run or change a very short snippet to apply the idea.";
      case "analyze":
        return "Have students trace steps, compare options, or fix a small broken example.";
      case "evaluate":
        return "Ask students to choose or critique approaches and briefly justify their choice.";
      case "create":
        return "Ask students to produce a small solution or short program.";
      default:
        return "Short concept or practice item.";
    }
  }

  const elements = {
    lessonHeading: document.getElementById("lessonHeading"),
    lessonTitleInput: document.getElementById("lessonTitleInput"),
    lessonDescriptionInput: document.getElementById("lessonDescriptionInput"),
    lessonOutcomesInput: document.getElementById("lessonOutcomesInput"),
    addSectionBtn: document.getElementById("addSectionBtn"),
    lessonSectionList: document.getElementById("lessonSectionList"),
    loadSampleLessonBtn: document.getElementById("loadSampleLessonBtn"),
    saveDraftBtn: document.getElementById("saveDraftBtn"),
    publishLessonBtn: document.getElementById("publishLessonBtn"),
    builderFeedback: document.getElementById("builderFeedback"),
    lessonStatusText: document.getElementById("lessonStatusText"),
    lessonCodeBox: document.getElementById("lessonCodeBox"),
    bloomLevelsList: document.getElementById("bloomLevelsList")
  };

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&" + "amp;")
      .replace(/</g, "&" + "lt;")
      .replace(/>/g, "&" + "gt;")
      .replace(/\"/g, "&" + "quot;")
      .replace(/'/g, "&#" + "39;");
  }

  function setFeedback(message, tone) {
    if (!elements.builderFeedback) return;
    elements.builderFeedback.textContent = message || "";
    elements.builderFeedback.classList.remove("error", "success");
    if (tone === "error") elements.builderFeedback.classList.add("error");
    if (tone === "success") elements.builderFeedback.classList.add("success");
  }

  // Publish modal utilities
  function ensurePublishModalStyle() {
    if (document.getElementById('alPublishModalStyle')) return;
    const css = "#alPublishOverlay{position:fixed;inset:0;background:rgba(2,6,23,0.5);display:flex;align-items:center;justify-content:center;z-index:9999}" +
      "#alPublishModal{background:var(--surface);border-radius:12px;padding:18px;max-width:520px;width:92%;box-shadow:var(--lift);color:var(--ink)}" +
      "#alPublishModal h2{margin:0 0 8px;font-size:18px}" +
      "#alPublishModal p{margin:8px 0;color:var(--muted)}" +
      "#alPublishModal .al-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}";
    const s = document.createElement('style');
    s.id = 'alPublishModalStyle';
    s.appendChild(document.createTextNode(css));
    document.head && document.head.appendChild(s);
  }

  function showPublishModal(code) {
    try {
      ensurePublishModalStyle();
      hidePublishModal();
      const overlay = document.createElement('div');
      overlay.id = 'alPublishOverlay';
      overlay.innerHTML = "<div id='alPublishModal' role='dialog' aria-modal='true' aria-labelledby='alPublishTitle'>" +
        "<h2 id='alPublishTitle'>Lesson Published</h2>" +
        "<p><strong>Code:</strong> " + escapeHtml(code || '') + "</p>" +
        "<p class='status-note'>Share the code with students; the lesson is accessible by code only.</p>" +
        "<div class='al-actions'><button id='alPublishGo' class='solid-btn primary'>Go to lessons</button><button id='alPublishClose' class='ghost-btn'>Close</button></div>" +
        "</div>";
      document.body && document.body.appendChild(overlay);

      const closeBtn = document.getElementById('alPublishClose');
      const goBtn = document.getElementById('alPublishGo');
      if (closeBtn) closeBtn.addEventListener('click', function () { hidePublishModal(); });
      if (goBtn) goBtn.addEventListener('click', function () { hidePublishModal(); window.location.href = 'teacherLesson.html'; });
    } catch (e) {
      console.error('Publish modal failed', e);
    }
  }

  function hidePublishModal() {
    const existing = document.getElementById('alPublishOverlay');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  function generateJoinCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i += 1) {
      code += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
    return code;
  }

  function parseLessonId() {
    const params = new URLSearchParams(window.location.search);
    return String(params.get("lessonId") || "").trim() || null;
  }

  function createSection() {
    return {
      id: "sec_" + Date.now() + "_" + Math.floor(Math.random() * 99999),
      title: "",
      bloomLevel: "remember",
      content: "",
      interactionType: "none",
      interactionPrompt: "",
      codeTemplate: "",
      expectedAnswer: "",
      mcqOptions: "",
      mcqCorrectIndex: "1",
      flagExpectation: "ZF=0,CF=0,SF=0"
    };
  }

  function normalizeFlagExpectation(raw) {
    const text = String(raw || "").toUpperCase();
    return {
      zf: /ZF\s*=\s*1/.test(text),
      cf: /CF\s*=\s*1/.test(text),
      sf: /SF\s*=\s*1/.test(text)
    };
  }

  function renderBloomSidebar() {
    if (!elements.bloomLevelsList) return;

    // Count sections by Bloom level
    const bloomCounts = {};
    BLOOM_LEVELS.forEach(function(level) {
      bloomCounts[level] = 0;
    });

    state.sections.forEach(function(section) {
      const level = normalizeBloom(section.bloomLevel || "remember");
      if (bloomCounts[level] !== undefined) {
        bloomCounts[level]++;
      }
    });

    elements.bloomLevelsList.innerHTML = BLOOM_LEVELS.map(function(level) {
      const count = bloomCounts[level] || 0;
      const hasSections = count > 0;
      return "<div class='bloom-level " + (hasSections ? "validated" : "") + "'>" +
        "<i class='" + (hasSections ? "fa-solid fa-check" : "fa-regular fa-circle") + "'></i>" +
        "<span>" + level.charAt(0).toUpperCase() + level.slice(1) + "</span>" +
        "<span style='margin-left:auto;font-size:11px;color:var(--muted);'>" + count + "</span>" +
        "</div>";
    }).join("");
  }

  function interactionHtml(section) {
    const type = String(section.interactionType || "none");
    const common = " data-id='" + escapeHtml(section.id) + "'";

    let html = ""
      + "<div class='form-field'>"
      + "<label>Micro-Challenge Type</label>"
      + "<select data-action='interactionType'" + common + ">"
      + "<option value='none' " + (type === "none" ? "selected" : "") + ">Concept only</option>"
      + "<option value='fill_blank' " + (type === "fill_blank" ? "selected" : "") + ">Fill in the blank</option>"
      + "<option value='mcq' " + (type === "mcq" ? "selected" : "") + ">Multiple choice</option>"
      + "<option value='flag_toggle' " + (type === "flag_toggle" ? "selected" : "") + ">Flag simulator</option>"
      + "</select>"
      + "</div>";

    if (type === "fill_blank") {
      html += ""
        + "<div class='form-field full'>"
        + "<label>Prompt</label>"
        + "<textarea data-action='interactionPrompt' maxlength='2000'" + common + " placeholder='MOV __, 5  (Type the correct register)'>" + escapeHtml(section.interactionPrompt) + "</textarea>"
        + "</div>"
        + "<div class='form-field full'>"
        + "<label>Code Template (optional)</label>"
        + "<input type='text' data-action='codeTemplate' maxlength='2000'" + common + " value='" + escapeHtml(section.codeTemplate) + "' placeholder='MOV __, 5'>"
        + "</div>"
        + "<div class='form-field'>"
        + "<label>Expected Answer</label>"
        + "<input type='text' data-action='expectedAnswer' maxlength='200'" + common + " value='" + escapeHtml(section.expectedAnswer) + "' placeholder='AX'>"
        + "</div>";
    }

    if (type === "mcq") {
      html += ""
        + "<div class='form-field full'>"
        + "<label>Question</label>"
        + "<textarea data-action='interactionPrompt' maxlength='2000'" + common + " placeholder='Why is this loop infinite?'>" + escapeHtml(section.interactionPrompt) + "</textarea>"
        + "</div>"
        + "<div class='form-field full'>"
        + "<label>Options (one per line)</label>"
        + "<textarea data-action='mcqOptions' maxlength='5000'" + common + " placeholder='Missing DEC CX&#10;Wrong register&#10;Stack overflow'>" + escapeHtml(section.mcqOptions) + "</textarea>"
        + "</div>"
        + "<div class='form-field'>"
        + "<label>Correct Option Number</label>"
        + "<input type='number' min='1' max='6' data-action='mcqCorrectIndex'" + common + " value='" + escapeHtml(section.mcqCorrectIndex || "1") + "'>"
        + "</div>";
    }

    if (type === "flag_toggle") {
      html += ""
        + "<div class='form-field full'>"
        + "<label>Prompt</label>"
        + "<textarea data-action='interactionPrompt' maxlength='2000'" + common + " placeholder='After CMP AX, BX with AX=3 and BX=5, what flags are set?'>" + escapeHtml(section.interactionPrompt) + "</textarea>"
        + "</div>"
        + "<div class='form-field'>"
        + "<label>Expected Flags</label>"
        + "<input type='text' data-action='flagExpectation' maxlength='500'" + common + " value='" + escapeHtml(section.flagExpectation || "ZF=0,CF=0,SF=0") + "' placeholder='ZF=0,CF=1,SF=1'>"
        + "</div>";
    }

    return html;
  }

  function applyBloomTemplate(section) {
    if (!section) return;
    const level = normalizeBloom(section.bloomLevel || section.bloom || "remember");

    function setIfEmpty(key, value) {
      if (!section[key] || String(section[key]).trim() === "") section[key] = value;
    }

    switch (level) {
      case "remember":
      case "understand":
        setIfEmpty("content", "Write a short explanation or definition for this concept. Keep it concise (1-3 paragraphs).\n\nExample: ...");
        setIfEmpty("interactionType", "mcq");
        setIfEmpty("interactionPrompt", "Quick check: Which statement best describes this concept?");
        setIfEmpty("mcqOptions", "Correct explanation\nPlausible distractor\nAnother distractor");
        setIfEmpty("mcqCorrectIndex", "1");
        break;
      case "apply":
        setIfEmpty("content", "Provide a short code snippet demonstrating the concept. Leave one part missing for the learner to fill.");
        setIfEmpty("interactionType", "fill_blank");
        setIfEmpty("interactionPrompt", "Fill the missing part of the code to make it work as described.");
        setIfEmpty("codeTemplate", "MOV __, 5");
        setIfEmpty("expectedAnswer", "AX");
        break;
      case "analyze":
        setIfEmpty("content", "Show a short example where register or flag behavior matters. Ask the student to reason about resulting flags.");
        setIfEmpty("interactionType", "flag_toggle");
        setIfEmpty("interactionPrompt", "After executing this sequence, which flags will be set? Toggle them to match the result.");
        setIfEmpty("flagExpectation", "ZF=0,CF=0,SF=0");
        break;
      case "evaluate":
      case "create":
        setIfEmpty("content", "Describe a small task or a buggy snippet. Ask students to propose or write a corrected solution (3-4 lines).\n\nExample: Bug: ...");
        setIfEmpty("interactionType", "fill_blank");
        setIfEmpty("interactionPrompt", "Fix the bug in the snippet or write the missing lines to achieve the goal.");
        setIfEmpty("codeTemplate", "MOV AX, BX\nADD AX, 5\n; Fix here");
        setIfEmpty("expectedAnswer", "[expected output or code] ");
        break;
      default:
        break;
    }
  }

  function renderSections() {
    if (!elements.lessonSectionList) return;
    if (!state.sections.length) {
      elements.lessonSectionList.innerHTML = "<p class='status-note'>No sections yet. Add your first section.</p>";
      renderBloomSidebar();
      return;
    }

    elements.lessonSectionList.innerHTML = state.sections.map(function (section, index) {
      return ""
        + "<article class='lesson-section-card'>"
        + "<div class='section-head'>"
        + "<h4 style='margin:0;'>Section " + (index + 1) + "</h4>"
        + "<button type='button' class='ghost-btn' data-action='remove' data-id='" + escapeHtml(section.id) + "'><i class='fa-solid fa-xmark'></i></button>"
        + "</div>"
        + "<div class='form-grid'>"
        + "<div class='form-field full'>"
        + "<label>Section Title</label>"
        + "<input type='text' data-action='title' maxlength='200' data-id='" + escapeHtml(section.id) + "' value='" + escapeHtml(section.title) + "' placeholder='e.g., Understand Register Roles'>"
        + "</div>"
        + "<div class='form-field'>"
        + "<label>Bloom Level</label>"
        + "<select data-action='bloom' data-id='" + escapeHtml(section.id) + "'>"
        + BLOOM_LEVELS.map(function (lv) {
            return "<option value='" + lv + "' " + (section.bloomLevel === lv ? "selected" : "") + ">" + lv.charAt(0).toUpperCase() + lv.slice(1) + "</option>";
          }).join("")
        + "</select>"
        + "<p class='status-note' style='margin-top:6px;'>" + escapeHtml(getBloomGuidance(section.bloomLevel || 'remember')) + "</p>"
        + "</div>"
        + "<div class='form-field full'>"
        + "<label>Instructional Content</label>"
        + "<textarea data-action='content' maxlength='50000' data-id='" + escapeHtml(section.id) + "' placeholder='Explain concept, include examples, prompts, and mini-checks...'>" + escapeHtml(section.content) + "</textarea>"
        + "</div>"
        + interactionHtml(section)
        + "</div>"
        + "</article>";
    }).join("");

    renderBloomSidebar();
  }

  function createSampleSections() {
    return [
      {
        id: "sample_sec_1",
        title: "AX Register Fundamentals",
        bloomLevel: "remember",
        content: "AX is the 16-bit accumulator register in 8086. It is commonly used by arithmetic instructions like ADD and SUB.",
        interactionType: "fill_blank",
        interactionPrompt: "Complete the instruction: MOV __, 5",
        codeTemplate: "MOV __, 5",
        expectedAnswer: "AX",
        mcqOptions: "",
        mcqCorrectIndex: "1",
        flagExpectation: "ZF=0,CF=0,SF=0"
      },
      {
        id: "sample_sec_2",
        title: "Loop Bug Hunter",
        bloomLevel: "analyze",
        content: "A loop needs a changing condition. If the counter is never decremented, the loop will run forever.",
        interactionType: "mcq",
        interactionPrompt: "Why is this loop infinite?\nMOV CX, 5\nTOP:\nJMP TOP",
        codeTemplate: "",
        expectedAnswer: "",
        mcqOptions: "Missing DEC CX\nWrong register used\nStack overflow",
        mcqCorrectIndex: "1",
        flagExpectation: "ZF=0,CF=0,SF=0"
      },
      {
        id: "sample_sec_3",
        title: "CMP and CPU Flags",
        bloomLevel: "apply",
        content: "CMP AX, BX subtracts BX from AX internally and updates flags. It does not store the subtraction result.",
        interactionType: "flag_toggle",
        interactionPrompt: "After CMP AX, BX with AX=3 and BX=5, choose the correct flags.",
        codeTemplate: "",
        expectedAnswer: "",
        mcqOptions: "",
        mcqCorrectIndex: "1",
        flagExpectation: "ZF=0,CF=1,SF=1"
      },
      {
        id: "sample_sec_4",
        title: "Create Challenge: Clear DX",
        bloomLevel: "create",
        content: "A quick way to clear a register is XOR reg, reg. This avoids needing an immediate constant.",
        interactionType: "fill_blank",
        interactionPrompt: "Fill in the blank to clear DX: XOR __, DX",
        codeTemplate: "XOR __, DX",
        expectedAnswer: "DX",
        mcqOptions: "",
        mcqCorrectIndex: "1",
        flagExpectation: "ZF=0,CF=0,SF=0"
      }
    ];
  }

  function loadSampleLessonTemplate() {
    elements.lessonTitleInput.value = "8086 Micro-Learning Starter Lesson";
    elements.lessonDescriptionInput.value = "A SoloLearn-style lesson path with short concepts and instant practice checks for core 8086 skills.";
    elements.lessonOutcomesInput.value = [
      "Identify the role of AX in arithmetic operations",
      "Diagnose a simple infinite loop bug",
      "Interpret ZF, CF, and SF after CMP",
      "Write a one-line register clear pattern"
    ].join("\n");

    state.sections = createSampleSections();
    renderSections();
    setFeedback("Sample lesson loaded. Review and publish when ready.", "success");
  }

  function buildPayload(status) {
    const title = String(elements.lessonTitleInput.value || "").trim();
    const description = String(elements.lessonDescriptionInput.value || "").trim();
    const outcomes = String(elements.lessonOutcomesInput.value || "")
      .split(/\r?\n/)
      .map(function (line) { return line.trim(); })
      .filter(Boolean);

    const sections = state.sections.map(function (section, index) {
      const interactionType = String(section.interactionType || "none");
      const interaction = { type: interactionType };

      if (interactionType === "fill_blank") {
        interaction.prompt = String(section.interactionPrompt || "").trim();
        interaction.codeTemplate = String(section.codeTemplate || "").trim();
        interaction.answer = String(section.expectedAnswer || "").trim();
      }

      if (interactionType === "mcq") {
        interaction.prompt = String(section.interactionPrompt || "").trim();
        interaction.options = String(section.mcqOptions || "")
          .split(/\r?\n/)
          .map(function (line) { return line.trim(); })
          .filter(Boolean);
        interaction.correctIndex = Math.max(0, (Number(section.mcqCorrectIndex || 1) || 1) - 1);
      }

      if (interactionType === "flag_toggle") {
        interaction.prompt = String(section.interactionPrompt || "").trim();
        interaction.expected = normalizeFlagExpectation(section.flagExpectation);
      }

      return {
        content_id: section.id || ("section_" + (index + 1)),
        title: String(section.title || "").trim(),
        content: String(section.content || "").trim(),
        contentType: "instruction",
        contentOrder: index + 1,
        bloomLevel: normalizeBloom(section.bloomLevel || "remember"),
        bloomWeight: BLOOM_WEIGHT[ normalizeBloom(section.bloomLevel || "remember") ] || BLOOM_WEIGHT.remember,
        bloomGuidance: String(getBloomGuidance(section.bloomLevel || "remember")),
        interaction: interaction
      };
    }).filter(function (section) {
      return Boolean(section.title) && Boolean(section.content);
    });

    const payload = {
      title: title,
      description: description,
      status: status,
      is_active: status === "published",
      bloom_taxonomy: {
        primaryLevel: "apply",
        outcomes: outcomes
      },
      lesson_content: sections,
      created_by: state.user.uid,
      created_by_email: state.user.email || "",
      created_by_name: (state.user.displayName || "").trim(),
      updated_at: new Date().toISOString()
    };

    return payload;
  }

  function validateForSave(status) {
    const errors = [];
    const title = String(elements.lessonTitleInput.value || "").trim();
    if (!title) {
      errors.push("Lesson title is required.");
    }
    const validSections = state.sections.filter(function (section) {
      return String(section.title || "").trim() && String(section.content || "").trim();
    });
    if (!validSections.length) {
      errors.push("Add at least one section with title and content.");
    }
    if (status === "published") {
      const outcomes = String(elements.lessonOutcomesInput.value || "").trim();
      if (!outcomes) {
        errors.push("Add at least one learning outcome before publishing.");
      }

      state.sections.forEach(function (section, index) {
        const type = String(section.interactionType || "none");
        if (type === "fill_blank" && !String(section.expectedAnswer || "").trim()) {
          errors.push("Section " + (index + 1) + " needs an expected answer for fill-in-the-blank.");
        }
        if (type === "mcq") {
          const options = String(section.mcqOptions || "").split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
          const answerIndex = (Number(section.mcqCorrectIndex || 1) || 1) - 1;
          if (options.length < 2) {
            errors.push("Section " + (index + 1) + " MCQ needs at least 2 options.");
          }
          if (answerIndex < 0 || answerIndex >= options.length) {
            errors.push("Section " + (index + 1) + " MCQ correct option number is out of range.");
          }
        }
      });
    }
    return errors;
  }

  async function saveLesson(status) {
    const errors = validateForSave(status);
    if (errors.length) {
      setFeedback(errors.join(" "), "error");
      return;
    }

    elements.saveDraftBtn.disabled = true;
    elements.publishLessonBtn.disabled = true;

    try {
      const payload = buildPayload(status);
      if (!state.lessonId) {
        payload.created_at = new Date().toISOString();
      }

      if (state.lessonId) {
        const { data: existing, error: fetchError } = await window.supabase
          .from("lessons")
          .select("share_code")
          .eq("id", state.lessonId)
          .single();

        const oldShareCode = (existing && existing.share_code) ? String(existing.share_code).trim() : "";

        if (status === "published" && !oldShareCode) {
          payload.share_code = generateJoinCode();
        } else if (oldShareCode) {
          payload.share_code = oldShareCode;
        }

        const { error: updateError } = await window.supabase
          .from("lessons")
          .update(payload)
          .eq("id", state.lessonId);

        if (updateError) throw updateError;
      } else {
        if (status === "published") {
          payload.share_code = generateJoinCode();
        }
        const { data: newLesson, error: insertError } = await window.supabase
          .from("lessons")
          .insert(payload)
          .select("id")
          .single();

        if (insertError) throw insertError;
        state.lessonId = newLesson.id;
      }

      if (status === "published") {
        const { data: lessonData, error: fetchErr } = await window.supabase
          .from("lessons")
          .select("share_code")
          .eq("id", state.lessonId)
          .single();

        const code = (lessonData && lessonData.share_code) || payload.share_code || "";

        if (elements.lessonCodeBox) {
          elements.lessonCodeBox.classList.remove("hidden");
          elements.lessonCodeBox.innerHTML = ""
            + "<strong>Lesson Published</strong><br>"
            + "Code: <strong>" + escapeHtml(code) + "</strong>";
        }
        if (elements.lessonStatusText) elements.lessonStatusText.textContent = "Lesson published and ready for student access.";
        try {
          showPublishModal(String(code));
        } catch (e) {
          console.error('Could not show publish modal', e);
        }
      } else {
        if (elements.lessonCodeBox) elements.lessonCodeBox.classList.add("hidden");
        if (elements.lessonStatusText) elements.lessonStatusText.textContent = "Draft saved.";
      }

      setFeedback(status === "published" ? "Lesson published successfully." : "Draft saved successfully.", "success");
    } catch (error) {
      console.error("Unable to save lesson:", error);
      setFeedback("Unable to save lesson right now.", "error");
    } finally {
      elements.saveDraftBtn.disabled = false;
      elements.publishLessonBtn.disabled = false;
    }
  }

  async function loadLessonForEdit(lessonId) {
    const { data: data, error } = await window.supabase
      .from("lessons")
      .select("*")
      .eq("id", lessonId)
      .single();

    if (error || !data) {
      throw new Error("Lesson not found.");
    }

    if (String(data.created_by || "") !== String(state.user.uid)) {
      throw new Error("You can only edit your own lessons.");
    }

    state.lessonId = data.id;
    elements.lessonHeading.textContent = "Edit Bloom-Aligned Lesson";
    elements.lessonTitleInput.value = String(data.title || "");
    elements.lessonDescriptionInput.value = String(data.description || "");

    const bloom = data.bloom_taxonomy || {};
    elements.lessonOutcomesInput.value = Array.isArray(bloom.outcomes) ? bloom.outcomes.join("\n") : "";

    const rawSections = Array.isArray(data.lesson_content) ? data.lesson_content : [];
    state.sections = rawSections.map(function (item, index) {
      const interaction = item.interaction || { type: "none" };
      const expectedFlags = interaction.expected || { zf: false, cf: false, sf: false };
      return {
        id: String(item.content_id || ("section_" + (index + 1))),
        title: String(item.title || ""),
        bloomLevel: normalizeBloom(String(item.bloomLevel || item.bloom || "remember")),
        content: String(item.content || ""),
        interactionType: String(interaction.type || "none"),
        interactionPrompt: String(interaction.prompt || ""),
        codeTemplate: String(interaction.codeTemplate || ""),
        expectedAnswer: String(interaction.answer || ""),
        mcqOptions: Array.isArray(interaction.options) ? interaction.options.join("\n") : "",
        mcqCorrectIndex: String((Number(interaction.correctIndex || 0) || 0) + 1),
        flagExpectation: "ZF=" + (expectedFlags.zf ? "1" : "0") + ",CF=" + (expectedFlags.cf ? "1" : "0") + ",SF=" + (expectedFlags.sf ? "1" : "0"),
        bloomWeight: Number(item.bloomWeight || BLOOM_WEIGHT[ normalizeBloom(item.bloomLevel || item.bloom) ] || BLOOM_WEIGHT.remember),
        bloomGuidance: String(item.bloomGuidance || getBloomGuidance(item.bloomLevel || item.bloom || "remember"))
      };
    });

    if (data.share_code) {
      if (elements.lessonCodeBox) {
        elements.lessonCodeBox.classList.remove("hidden");
        elements.lessonCodeBox.innerHTML = "" + "<strong>Published Code</strong><br>" + "Code: <strong>" + escapeHtml(data.share_code || "") + "</strong>";
      }
      if (elements.lessonStatusText) elements.lessonStatusText.textContent = "Lesson published and ready for student access.";
    }

    state.lessonLoaded = true;
    renderSections();
  }

  function attachEvents() {
    elements.addSectionBtn.addEventListener("click", function () {
      const s = createSection();
      applyBloomTemplate(s);
      state.sections.push(s);
      renderSections();
    });

    elements.lessonSectionList.addEventListener("input", function (event) {
      const target = event.target;
      const action = target.getAttribute("data-action");
      const sectionId = target.getAttribute("data-id");
      if (!action || !sectionId) return;
      const section = state.sections.find(function (item) { return item.id === sectionId; });
      if (!section) return;

      if (action === "title") section.title = target.value;
      if (action === "content") section.content = target.value;
      if (action === "bloom") section.bloomLevel = target.value;
      if (action === "interactionType") section.interactionType = target.value;
      if (action === "interactionPrompt") section.interactionPrompt = target.value;
      if (action === "codeTemplate") section.codeTemplate = target.value;
      if (action === "expectedAnswer") section.expectedAnswer = target.value;
      if (action === "mcqOptions") section.mcqOptions = target.value;
      if (action === "mcqCorrectIndex") section.mcqCorrectIndex = target.value;
      if (action === "flagExpectation") section.flagExpectation = target.value;

      if (action === "bloom") {
        applyBloomTemplate(section);
        renderSections();
        return;
      }

      if (action === "interactionType") {
        renderSections();
      }
    });

    elements.lessonSectionList.addEventListener("change", function (event) {
      const target = event.target;
      const action = target.getAttribute("data-action");
      const sectionId = target.getAttribute("data-id");
      if (!sectionId) return;
      const section = state.sections.find(function (item) { return item.id === sectionId; });
      if (!section) return;

      if (action === "bloom") {
        section.bloomLevel = target.value;
        applyBloomTemplate(section);
        renderSections();
        return;
      }
      if (action === "interactionType") {
        section.interactionType = target.value;
        renderSections();
      }
    });

    elements.lessonSectionList.addEventListener("click", function (event) {
      const button = event.target.closest("button[data-action='remove']");
      if (!button) return;
      const sectionId = button.getAttribute("data-id");
      state.sections = state.sections.filter(function (item) { return item.id !== sectionId; });
      renderSections();
    });

    elements.saveDraftBtn.addEventListener("click", function () {
      saveLesson("draft");
    });

    if (elements.loadSampleLessonBtn) {
      elements.loadSampleLessonBtn.addEventListener("click", function () {
        loadSampleLessonTemplate();
      });
    }

    elements.publishLessonBtn.addEventListener("click", function () {
      saveLesson("published");
    });
  }

  async function initializeForProfessor(user) {
    state.user = user;

    const { data: userData, error: userError } = await window.supabase
      .from("user_profiles")
      .select("*")
      .eq("id", state.user.uid)
      .single();

    if (userError || !userData) {
      throw new Error("User profile not found.");
    }

    const role = String(userData.role || "student").toLowerCase();
    if (role !== "teacher" && role !== "professor") {
      window.location.href = role === "student" ? "student-home.html" : "/";
      return;
    }

    attachEvents();
    state.sections = [createSection()];
    renderSections();

    const lessonId = parseLessonId();
    if (lessonId) {
      await loadLessonForEdit(lessonId);
    }
  }

  (async function initializeWithSupabase() {
    try {
      const supabaseClient = window.supabase;
      if (!supabaseClient) {
        console.error("Teacher lesson create: supabase client not found");
        setFeedback("Authentication not available. Please refresh.", "error");
        return;
      }

      const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();

      if (sessionError || !session || !session.user) {
        window.location.href = "login.html";
        return;
      }

      const user = {
        uid: session.user.id,
        email: session.user.email || "",
        displayName: session.user.user_metadata?.full_name || session.user.user_metadata?.name || ""
      };

      initializeForProfessor(user).catch(function (error) {
        console.error("Teacher lesson initialize error:", error);
        setFeedback(error.message || "Unable to initialize lesson builder.", "error");
      });
    } catch (err) {
      console.error("Teacher lesson create supabase init error:", err);
      setFeedback("Unable to initialize lesson builder.", "error");
    }
  })();
})();
// AssemblyLab student-profile-view.js — read-only student profile card for
// teachers. Opened by clicking a student in the lesson drawer roster, the
// quiz drawer submissions, or a class list:
//   window.AssemblyLabStudentProfile.open(studentId)
//
// Shows identity (photo, name, email, student ID), academic record (program,
// year level, section from user_profiles), and enrollments with a
// "your section" flag on classes the viewing teacher owns — so a teacher can
// tell at a glance whether the student belongs to her section.
//
// Reads go through RLS: teachers may select profiles of students enrolled in
// their own classes (033 teaches_student policy) plus the same
// class_students -> classes join sections.js uses. Anything RLS withholds
// renders as unavailable, never as an error.
(function (global) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function blank(value) {
    var s = String(value == null ? '' : value).trim();
    return s ? s : 'Not on record';
  }

  function displayName(p) {
    var full = ((p && p.firstname) || '') + ' ' + ((p && p.lastname) || '');
    full = full.trim();
    if (full) return full;
    if (p && p.email) return String(p.email).split('@')[0];
    return 'Student';
  }

  function initialsOf(name) {
    return String(name || '').trim().split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase() || '?';
  }

  function avatarHtml(p) {
    var url = (p && (p.profilePhotoUrl || p.profilePhotoDataUrl)) || '';
    if (url) return "<span class='spv-avatar' aria-hidden='true'><img src='" + esc(url) + "' alt='' loading='lazy'></span>";
    return "<span class='spv-avatar' aria-hidden='true'>" + esc(initialsOf(displayName(p))) + "</span>";
  }

  function overlay() {
    var ov = document.getElementById('studentProfileViewer');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'studentProfileViewer';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'spvTitle');
    ov.style.cssText = 'position:fixed;inset:0;z-index:2000;display:none;align-items:center;justify-content:center;padding:18px;background:rgba(15,23,42,0.5);';
    ov.innerHTML = ''
      + '<style>'
      + '#studentProfileViewer.open{display:flex;}'
      + '#studentProfileViewer .spv-card{width:min(440px,100%);max-height:86vh;overflow-y:auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 30px 60px rgba(15,23,42,0.25);padding:20px;font-family:inherit;color:#0f172a;}'
      + '#studentProfileViewer .spv-head{display:flex;gap:12px;align-items:center;margin-bottom:4px;}'
      + '#studentProfileViewer .spv-avatar{width:52px;height:52px;flex:none;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:17px;color:#fff;background:linear-gradient(135deg,#3b82f6,#2563eb);overflow:hidden;}'
      + '#studentProfileViewer .spv-avatar img{width:100%;height:100%;object-fit:cover;display:block;}'
      + '#studentProfileViewer .spv-title{margin:0;font-size:17px;font-weight:800;letter-spacing:-0.01em;}'
      + '#studentProfileViewer .spv-sub{margin:2px 0 0;font-size:12.5px;color:#64748b;word-break:break-all;}'
      + '#studentProfileViewer .spv-section{margin-top:14px;border-top:1px solid #f1f5f9;padding-top:12px;}'
      + '#studentProfileViewer .spv-label{margin:0 0 8px;font-size:11px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:#64748b;}'
      + '#studentProfileViewer .spv-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;}'
      + '#studentProfileViewer .spv-field{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;}'
      + '#studentProfileViewer .spv-field small{display:block;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;}'
      + '#studentProfileViewer .spv-field span{font-size:13.5px;font-weight:700;}'
      + '#studentProfileViewer .spv-class{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;margin-bottom:6px;font-size:13px;font-weight:700;}'
      + '#studentProfileViewer .spv-class small{font-weight:600;color:#64748b;}'
      + '#studentProfileViewer .spv-pill{display:inline-block;font-size:11px;font-weight:800;border-radius:999px;padding:3px 10px;}'
      + '#studentProfileViewer .spv-pill.mine{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;}'
      + '#studentProfileViewer .spv-pill.other{background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0;}'
      + '#studentProfileViewer .spv-note{font-size:12.5px;color:#64748b;line-height:1.55;margin:0;}'
      + '#studentProfileViewer .spv-actions{display:flex;justify-content:flex-end;margin-top:16px;}'
      + '#studentProfileViewer .spv-close{border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:9px 16px;font-size:13px;font-weight:800;cursor:pointer;color:#0f172a;}'
      + '#studentProfileViewer .spv-close:hover{border-color:#3b82f6;color:#1d4ed8;}'
      + '#studentProfileViewer .spv-close:focus-visible{outline:2px solid #2563eb;outline-offset:2px;}'
      + '</style>'
      + '<div class="spv-card">'
      + '<div class="spv-head"><span id="spvAvatar"></span><div style="min-width:0;"><h2 class="spv-title" id="spvTitle">Student</h2><p class="spv-sub" id="spvEmail"></p></div></div>'
      + '<div id="spvBody"></div>'
      + '<div class="spv-actions"><button class="spv-close" id="spvCloseBtn" type="button">Close</button></div>'
      + '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
    var closeBtn = ov.querySelector('#spvCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', close);
    return ov;
  }

  if (!global.__spvEscapeWired) {
    global.__spvEscapeWired = true;
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      var ov = document.getElementById('studentProfileViewer');
      if (ov && ov.classList.contains('open')) close();
    });
  }

  function close() {
    var ov = document.getElementById('studentProfileViewer');
    if (!ov) return;
    ov.classList.remove('open');
    ov.removeAttribute('data-student');
  }

  async function teacherUid() {
    try {
      if (!global.supabase || !global.supabase.auth) return '';
      var res = await global.supabase.auth.getSession();
      var session = res && res.data ? res.data.session : null;
      return (session && session.user && session.user.id) || '';
    } catch (e) { return ''; }
  }

  async function load(studentId) {
    var sb = global.supabase;
    if (!sb || typeof sb.from !== 'function') throw new Error('unavailable');
    var profRes = await sb.from('user_profiles')
      .select('id,firstname,lastname,email,profilePhotoUrl,profilePhotoDataUrl,student_id,program,section,year_level')
      .eq('id', studentId)
      .maybeSingle();
    if ((profRes && profRes.error) || !profRes || !profRes.data) throw new Error('unavailable');
    var profile = profRes.data;
    var enrollRes = await sb.from('class_students')
      .select('class_id, classes(id,title,professor_id,program,year_level)')
      .eq('student_id', studentId)
      .limit(50);
    var enrollments = [];
    if (!enrollRes.error && enrollRes.data) {
      enrollRes.data.forEach(function (row) {
        var c = row && row.classes;
        if (!c || !c.id) return;
        enrollments.push({
          id: String(c.id),
          title: String(c.title || 'Untitled section'),
          professorId: String(c.professor_id || ''),
          meta: [c.program, c.year_level].filter(Boolean).join(' · ')
        });
      });
    }
    var uid = await teacherUid();
    return { profile: profile, enrollments: enrollments, teacherUid: uid };
  }

  function paint(ov, result) {
    var p = result.profile;
    var name = displayName(p);
    ov.querySelector('#spvAvatar').innerHTML = avatarHtml(p);
    ov.querySelector('#spvTitle').textContent = name;
    ov.querySelector('#spvEmail').textContent = String(p.email || '');
    var mine = result.enrollments.filter(function (c) { return c.professorId && result.teacherUid && c.professorId === result.teacherUid; });
    var others = result.enrollments.filter(function (c) { return !(c.professorId && result.teacherUid && c.professorId === result.teacherUid); });
    var verdict = mine.length
      ? "<p class='spv-note'><span class='spv-pill mine'>Your section</span> Enrolled in " + mine.length + " of your section" + (mine.length === 1 ? '' : 's') + ": " + esc(mine.map(function (c) { return c.title; }).join(', ')) + ".</p>"
      : "<p class='spv-note'><span class='spv-pill other'>Not your section</span> Not enrolled in any of your sections.</p>";
    var classRows = result.enrollments.map(function (c) {
      var isMine = c.professorId && result.teacherUid && c.professorId === result.teacherUid;
      return "<div class='spv-class'><span class='spv-pill " + (isMine ? "mine" : "other") + "'>" + (isMine ? "Your section" : "Other section") + "</span>"
        + "<span>" + esc(c.title) + "</span>"
        + (c.meta ? "<small>" + esc(c.meta) + "</small>" : "") + "</div>";
    }).join('');
    ov.querySelector('#spvBody').innerHTML = ''
      + "<div class='spv-section'><p class='spv-label'>Academic record</p><div class='spv-grid'>"
      + "<div class='spv-field'><small>Student ID</small><span>" + esc(blank(p.student_id)) + "</span></div>"
      + "<div class='spv-field'><small>Program</small><span>" + esc(blank(p.program)) + "</span></div>"
      + "<div class='spv-field'><small>Year level</small><span>" + esc(blank(p.year_level)) + "</span></div>"
      + "<div class='spv-field'><small>Section</small><span>" + esc(blank(p.section)) + "</span></div>"
      + "</div></div>"
      + "<div class='spv-section'><p class='spv-label'>Enrollment</p>"
      + verdict
      + (classRows ? "<div style='margin-top:8px;'>" + classRows + "</div>" : "<p class='spv-note' style='margin-top:6px;'>No enrollments visible.</p>")
      + "</div>";
  }

  // openStudentProfile paints a loading state synchronously so callers stay
  // simple; the fetch resolves into it, guarded against a newer open().
  function openStudentProfile(id) {
    var studentId = String(id || '').trim();
    if (!studentId) return;
    var ov = overlay();
    ov.querySelector('#spvAvatar').innerHTML = '';
    ov.querySelector('#spvTitle').textContent = 'Loading…';
    ov.querySelector('#spvEmail').textContent = '';
    ov.querySelector('#spvBody').innerHTML = "<p class='spv-note'>Loading profile…</p>";
    ov.classList.add('open');
    ov.setAttribute('data-student', studentId);
    var closeBtn = ov.querySelector('#spvCloseBtn');
    if (closeBtn) { try { closeBtn.focus(); } catch (e) {} }
    load(studentId).then(function (result) {
      if (ov.getAttribute('data-student') !== studentId) return;
      paint(ov, result);
    }).catch(function () {
      if (ov.getAttribute('data-student') !== studentId) return;
      ov.querySelector('#spvTitle').textContent = 'Profile unavailable';
      ov.querySelector('#spvBody').innerHTML = "<p class='spv-note'>This student's profile could not be loaded. They may not be enrolled in any of your sections.</p>";
    });
  }

  global.AssemblyLabStudentProfile = global.AssemblyLabStudentProfile || {
    open: openStudentProfile,
    close: close
  };
})(typeof window !== 'undefined' ? window : globalThis);

# Chapter 1 — Introduction

System: AssemblyLab

One-line summary
----------------
AssemblyLab is an interactive learning environment for introductory computer architecture and 8086 assembly programming that combines a program editor, execution visualizer, lesson library, assessments, and teacher administration tools.

Purpose
-------
This chapter introduces the goals, scope, and high-level design of AssemblyLab. The system is intended to teach core computer-architecture concepts and the 8086 instruction set through hands-on simulation, guided lessons, and small assessments.

Scope and Objectives
--------------------
- Provide an in-browser 8086 program editor and step-by-step execution visualizer.
- Offer curated sample programs in a Program Library to illustrate concepts.
- Present lessons that teach binary, logic gates, memory, and instruction behavior.
- Assess students with quizzes and automatic feedback.
- Allow teachers to manage lessons, quizzes, and student accounts via an Admin Command Desk.
- Support user registration and verification to protect student data and preserve progress.

Stakeholders
------------
- Students: primary learners using guided lessons and the emulator.
- Teachers / Professors: create lessons and evaluate students.
- Course administrators: maintain content and user accounts.

System Capabilities (Modules)
----------------------------
A. Registration and Verification Module
   - Manages user sign-up, account verification, and basic account recovery flows.

B. Program Editor and Execution Module
   - Provides an editor for writing 8086 assembly, and a step-by-step execution mode that visualizes CPU registers, flags, and memory states while executing instructions.

C. Program Library Module
   - Hosts simple sample programs (examples and exercises) that students can load into the editor.

D. Learning Module
   - Contains lessons on binary arithmetic, logic gates, memory organization, and instruction semantics with inline examples.

E. Assessment Module
   - Creates and runs quizzes to evaluate student understanding and provides immediate feedback and scores.

F. Admin Command Desk Module
   - Teacher-facing interface for managing class rosters, content, and reviewing student progress.

Architecture & Technologies
--------------------------
- Frontend: HTML/CSS/JavaScript (single-page components for editor, emulator, and dashboards).
- Emulator: JavaScript 8086 execution engine with register/memory state visualization.
- Backend (optional local/node): user account management, persistence for lessons and quiz results (see `backend/server.js`).

Privacy & Security
------------------
- User registration and email verification reduce account spoofing.
- Minimal personal data should be stored; prefer identifiers and hashed credentials when possible.

Assumptions & Limitations
-------------------------
- Emulator is a pedagogical simulator (not a cycle-accurate CPU).
- Networked features rely on the provided backend server; offline demo can be done with static files.

Next chapters
-------------
Chapter 2 will describe the system design and data models. Chapter 3 will detail the emulator execution engine and lesson content authoring.

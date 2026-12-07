# KnowledgeBridge Third-Party Notices

Licenses, attribution and distribution duties for the software, models, fonts, icons and content that KnowledgeBridge
uses.

## Overview

KnowledgeBridge is built on open-source software. Most of it is downloaded during the build and is not stored in this
repository. This document lists each component, its license as published by its authors, and the duties that apply
when you **share the source code**, **run the application** or **publish built container images**.

Licenses were checked on December 7, 2026 against each project's official repository or website. This document is
an engineering summary, not legal advice. Before a commercial release, have the inventory reviewed by someone
qualified to give legal advice.

## Contents

1. [Project license](#1-project-license)
2. [Application libraries](#2-application-libraries)
3. [Services in the containers](#3-services-in-the-containers)
4. [AI models](#4-ai-models)
5. [Fonts and icons](#5-fonts-and-icons)
6. [Project content](#6-project-content)
7. [Trademarks](#7-trademarks)
8. [Distribution duties](#8-distribution-duties)
9. [Release checklist](#9-release-checklist)

## 1. Project license

KnowledgeBridge is copyright (c) 2026 Mukhesh Raghava Katragadda, Monika Juttiga, Praveen Kumar and Marlon Jones,
and is released under the [MIT License](LICENSE). Anyone may use, copy, modify and distribute it, provided the
copyright notice and the license text stay with every copy. To cite the project, use [CITATION.cff](CITATION.cff).

## 2. Application libraries

- **Web app (npm):** React, React Router, TanStack Query, React Hook Form, Zod, pdf.js, docx, mammoth, Phosphor
  Icons, Fluent System Icons and their dependencies, under MIT, Apache-2.0, BSD and ISC licenses. The full list with
  each license text is published with the web app in
  [third-party-notices.txt](frontend/public/third-party-notices.txt), [licenses/](frontend/public/licenses) and
  [runtime-license-manifest.json](frontend/public/licenses/runtime-license-manifest.json).
- **Backend (Maven):** Spring Boot, Spring Security, Flyway, Apache PDFBox, Apache POI, Apache Commons CSV and their
  dependencies, mostly under Apache-2.0. Run `mvn -f backend/pom.xml dependency:list` for the exact versions.
- **Python services:** faster-whisper (MIT) and huggingface-hub (Apache-2.0), installed from
  [tools/media/requirements.txt](tools/media/requirements.txt), with the packages they bring in: CTranslate2 (MIT),
  onnxruntime (MIT), tokenizers (Apache-2.0) and PyAV (BSD-3-Clause, whose binary wheels include LGPL-licensed
  FFmpeg libraries).

## 3. Services in the containers

The Docker build downloads these programs into the images. None of them is stored in this repository.

- **PostgreSQL 18:** PostgreSQL License, a permissive license similar to BSD and MIT.
- **GBrain:** MIT, pinned to a tested release in [gbrain.Dockerfile](deploy/docker/gbrain.Dockerfile).
- **Bun:** MIT. Bun statically links JavaScriptCore and WebKit, which are LGPL-2 licensed, and tinycc, which is
  LGPL-2.1 licensed. Bun's own license file gives the relinking instructions the LGPL requires.
- **Eclipse Temurin (Java 21):** GNU General Public License, version 2 with the Classpath Exception.
- **Caddy:** Apache-2.0.
- **FFmpeg:** LGPL-2.1 or later; a build that includes optional GPL parts is GPL as a whole. The backend image uses
  the Ubuntu package, which is built with GPL parts.
- **Tesseract OCR:** Apache-2.0; it uses Leptonica, which has a BSD-style license.
- **Node.js:** MIT; used only to build the web app and not shipped in the final web image.
- **Base images:** Ubuntu, Debian and Alpine packages, each under its own license, listed in the image's package
  database.

## 4. AI models

- **Speech recognition:** the faster-whisper `small` model (Systran/faster-whisper-small), MIT, converted from
  OpenAI Whisper, whose code and model weights are MIT licensed. It downloads on first use and runs locally.
- **Re-ranking:** cross-encoder/ms-marco-MiniLM-L-6-v2, Apache-2.0. It was trained on the MS MARCO passage-ranking
  data; the model card does not state the terms of that data set, so review them before commercial use.
- **Hosted AI models:** models from OpenAI, Anthropic, Google, OpenRouter, Hugging Face and others are used under each
  administrator's own account and that provider's terms. KnowledgeBridge stores no provider keys of its own.

## 5. Fonts and icons

- **Inter, Source Serif 4 and JetBrains Mono:** SIL Open Font License 1.1, self-hosted without modification. License
  files are in [frontend/public/fonts](frontend/public/fonts).
- **Optional appearance fonts (Fontsource):** SIL Open Font License 1.1, listed in
  [optional-font-licenses.txt](frontend/public/fonts/optional-font-licenses.txt).
- **Phosphor Icons and Fluent System Icons:** MIT. Use of Microsoft's Fluent icons does not imply Microsoft
  sponsorship.
- **Brand logos on the home page:** from [Simple Icons](https://simpleicons.org) (CC0 1.0), copied into
  `frontend/src/features/home/integrationLogos.ts` by `frontend/scripts/brand-logos.mjs`. The logos remain trademarks
  of their owners (section 7); brands without a freely licensed logo are shown as a monogram.

## 6. Project content

- **Text, illustrations, diagrams and the logo** were created for this project.
- **Screenshots** show the application's own demo workspace. All names, email addresses and documents in it are
  fictional and use reserved example domains (`example.com`, `knowledgebridge.example`).
- **Sample files** in [test-documents](test-documents) were written for this project and contain fictional data only.
- **Team names and photos** appear on the public home page. Publish a person's photo, email
  address or profile link only with that person's consent.

## 7. Trademarks

Product and company names and logos such as Confluence, Jira, Slack, Microsoft Teams, Google Drive, GitHub, Notion, OpenAI,
Anthropic, Docker and PostgreSQL are trademarks of their owners. They are used only to describe compatibility.
KnowledgeBridge is not affiliated with or endorsed by any of them.

## 8. Distribution duties

- **Sharing the source code** (this repository): keep this file, the notices in `frontend/public`, and every license
  file that the repository contains. No third-party binaries are included.
- **Running the application** for your own organization: follow the provider terms of any hosted AI model or plugin
  you connect, and the duties in the [Privacy Notice](PRIVACY.md).
- **Publishing built container images** (for example with the release workflow to GitHub Container Registry): the
  images contain GPL and LGPL software (FFmpeg, Temurin, Bun's JavaScriptCore and WebKit). Make the corresponding
  source available, for example by linking the Ubuntu and Debian source packages and the upstream release tags, keep
  the license files that the packages install under `/usr/share/doc`, and include this notice with the images.

## 9. Release checklist

1. Keep the MIT `LICENSE` and its copyright notice unchanged.
2. Confirm consent for every team photo, email address and profile link shown on the home page.
3. Re-record the presentation narration in the team's own voices, or confirm the voice terms.
4. Review the MS MARCO data terms before any commercial use of the re-ranking model.
5. Before publishing container images, add the source and license references described in section 8.
6. Regenerate the web app's license manifest after dependency updates.

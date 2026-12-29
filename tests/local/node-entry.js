// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - local real-data harness, Node side (not shipped)
// ----------------------------------------------------------------------------
// node-entry.js - Released 2026-11-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 0.0.1
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * Every core file plus the shared latency driver, for tests/local/node-real.js
 * (loaded with tools/pjsr-node.js).
 */

#include "../../src/core/MLRNumerics.js"
#include "../../src/core/MLRForwardModel.js"
#include "../../src/core/MLRRenderer.js"
#include "../../src/core/MLRMetadata.js"
#include "../../src/core/MLRMaps.js"
#include "../../src/core/MLRLocal.js"
#include "../../src/core/MLRGhostDisc.js"
#include "../../src/core/MLRSynthetic.js"
#include "../../src/core/MLRMetrics.js"
#include "../../src/core/MLRVanes.js"
#include "../../src/core/MLRLatticeFit.js"
#include "../../src/core/MLRGhostFit.js"
#include "../../src/core/MLRAdjust.js"
#include "../../src/core/MLRRemoval.js"
#include "../../src/core/MLRFloor.js"
#include "../../src/core/MLRMask.js"
#include "../../src/core/MLRDetect.js"
#include "../../src/core/MLRFieldMap.js"
#include "../../src/core/MLRSpikes.js"
#include "../../src/core/MLRSourceLocate.js"
#include "../../src/core/MLRPipeline.js"
#include "../../src/core/MLRPlan.js"
#include "../../src/core/MLRReflections.js"
#include "../../src/core/MLRStack.js"
#include "../../src/core/MLRStarGhosts.js"
#include "../../src/core/MLREdges.js"
#include "../../src/core/MLRVaneLook.js"
// the pattern outline and the telescope profiles, for the scorers'
// pictures and saved results (2026-12-03)
#include "../../src/core/MLRLadder.js"
#include "../../src/core/MLRProfiles.js"
#include "MLRLatency.js"

// ----------------------------------------------------------------------------
// EOF node-entry.js - Released 2026-11-29
#include "../../src/core/MLRSky.js"
#include "../../src/core/MLRGrid.js"

import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {creditedWork} from '../obsidian/daily-register.js';
import {updateLedger} from '../obsidian/note-ledger.js';





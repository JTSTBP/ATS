// SignuDoc (c) 2026 Nyllon Software. MIT. See THIRD_PARTY_NOTICES.md
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SigningStepError = void 0;
exports.signingStepOf = signingStepOf;
exports.normalizeSigningSteps = normalizeSigningSteps;
exports.hasSharedSigningStep = hasSharedSigningStep;
exports.firstStepSigners = firstStepSigners;
exports.routeAfterSignatures = routeAfterSignatures;
exports.isEarlierStep = isEarlierStep;
exports.joinNames = joinNames;
exports.removeListedSigner = removeListedSigner;
exports.moveListedSigner = moveListedSigner;
exports.describeSigningOrderCount = describeSigningOrderCount;
class SigningStepError extends Error {
    constructor(message) {
        super(message);
        this.name = "SigningStepError";
    }
}
exports.SigningStepError = SigningStepError;
function signingStepOf(signer) {
    return typeof signer.signingStep === "number" && signer.signingStep > 0
        ? signer.signingStep
        : (signer.signOrder ?? 0);
}
/**
 * The steps to store for a list of signers, given in the list's order. With
 * no steps given, each signer gets their own, one after the other. Given
 * steps must not go down the list, and are renumbered 1, 2, 3 without gaps,
 * so "1, 1, 4" is stored as "1, 1, 2".
 */
function normalizeSigningSteps(requested) {
    const given = requested.filter((step) => typeof step === "number");
    if (given.length === 0) {
        return requested.map((_, index) => index + 1);
    }
    if (given.length !== requested.length) {
        throw new SigningStepError("Give every signer a step in the signing order, or none of them.");
    }
    const steps = [];
    let previous = null;
    let current = 0;
    for (const step of given) {
        if (!Number.isInteger(step) || step < 1) {
            throw new SigningStepError("Steps in the signing order start at 1.");
        }
        if (previous !== null && step < previous) {
            throw new SigningStepError("List the signers in signing order: a later step cannot come before an earlier one.");
        }
        if (step !== previous) {
            current += 1;
            previous = step;
        }
        steps.push(current);
    }
    return steps;
}
/** True when at least two signers sign at the same time. */
function hasSharedSigningStep(signers) {
    const seen = new Set();
    for (const signer of signers) {
        const step = signingStepOf(signer);
        if (seen.has(step)) {
            return true;
        }
        seen.add(step);
    }
    return false;
}
/** The signers of the first step, in list order. */
function firstStepSigners(signers) {
    if (signers.length === 0) {
        return [];
    }
    const first = Math.min(...signers.map(signingStepOf));
    return sortByPlace(signers.filter((signer) => signingStepOf(signer) === first));
}
/**
 * What happens to the order once the signers marked signed have signed:
 * who is still waiting in the current step, and, when nobody is, who is
 * invited next. Nobody waiting and nobody next means everyone has signed.
 */
function routeAfterSignatures(signers) {
    const waiting = sortByPlace(signers.filter((signer) => signer.status === "notified"));
    if (waiting.length > 0) {
        return { next: [], waiting };
    }
    const pending = signers.filter((signer) => signer.status === "pending");
    return { next: firstStepSigners(pending), waiting: [] };
}
function sortByPlace(signers) {
    return [...signers].sort((left, right) => (left.signOrder ?? 0) - (right.signOrder ?? 0));
}
/**
 * Every signer whose step comes before this one's. Their fields are already
 * filled in when this signer's turn starts. Signers of the same step may or
 * may not have signed yet.
 */
function isEarlierStep(signer, than) {
    return signingStepOf(signer) < signingStepOf(than);
}
/** "Alex", "Alex and Sam", "Alex, Sam and Kim". */
function joinNames(names) {
    if (names.length <= 1) {
        return names[0] ?? "";
    }
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
/** Each listed signer's step, from 1. */
function listedSteps(signers) {
    const steps = [];
    for (const [index, signer] of signers.entries()) {
        const previous = steps[index - 1];
        steps.push(previous === undefined
            ? 1
            : signer.withPrevious
                ? previous
                : previous + 1);
    }
    return steps;
}
/** The signers, each with the step given for them in `steps`. */
function inSteps(signers, steps) {
    return signers.map((signer, index) => {
        const withPrevious = index > 0 && steps[index] === steps[index - 1];
        return signer.withPrevious === withPrevious
            ? signer
            : { ...signer, withPrevious };
    });
}
/**
 * The list without the signer at `index`. Everyone else stays in their
 * step: the signer after one who started a step does not join the step
 * before.
 */
function removeListedSigner(signers, index) {
    const keep = (_, at) => at !== index;
    return inSteps(signers.filter(keep), listedSteps(signers).filter(keep));
}
/**
 * The list with the signer at `index` moved one place earlier or later.
 * Everyone else stays in their step. The moved signer stays in theirs when
 * changing places with someone of the same step, joins a step they land in
 * the middle of, and otherwise has a step of their own.
 */
function moveListedSigner(signers, index, direction) {
    const target = direction === "earlier" ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= signers.length) {
        return signers;
    }
    const steps = listedSteps(signers);
    const step = steps[index];
    const moved = [...signers];
    const movedSteps = [...steps];
    const [signer] = moved.splice(index, 1);
    movedSteps.splice(index, 1);
    const before = movedSteps[target - 1];
    const after = movedSteps[target];
    // 0 is no step's number, so it is a step of their own.
    const newStep = steps[target] === step
        ? step
        : before !== undefined && before === after
            ? before
            : 0;
    moved.splice(target, 0, signer);
    movedSteps.splice(target, 0, newStep);
    return inSteps(moved, movedSteps);
}
/** "2 signers", or "2 signers · 1 approver" when someone only approves. */
function describeSigningOrderCount(people) {
    const approverCount = people.filter((person) => person.role === "approver").length;
    const signerCount = people.length - approverCount;
    const signers = `${String(signerCount)} ${signerCount === 1 ? "signer" : "signers"}`;
    return approverCount > 0
        ? `${signers} · ${String(approverCount)} ${approverCount === 1 ? "approver" : "approvers"}`
        : signers;
}

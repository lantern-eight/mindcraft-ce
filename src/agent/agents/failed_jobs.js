// SPDX-License-Identifier: CC0-1.0
// Jobs that failed, by the model that had them, so that the Brain can be told when a stronger model of its roster is
// worth a try (`model_selection`). Nothing is chosen here: the Brain is told, and names a model or not.

const ENOUGH = 2; // how often the same job fails on one model before the Brain is told
const KEPT = 20;

/** How a roster entry is scored over all it was given a score for, or null. */
function strength(entry) {
    const scores = Object.values(entry?.scores ?? {});
    return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
}

export class FailedJobs {
    /**
     * @param {object} agent
     * @param {(a: string, b: string) => boolean} same - whether two objectives are nearly the same
     */
    constructor(agent, same) {
        this.agent = agent;
        this.same = same;
        this.failed = [];
    }

    /** Notes a job that was done: how it failed before says nothing any more. */
    done({ objective }) { this.failed = this.failed.filter(job => !this.same(job.objective, objective)); }

    /**
     * Notes a job that failed.
     * @param {{objective: string, model?: string}} directive
     * @returns {string} what to tell the Brain of it, or '' for nothing
     */
    note({ objective, model }) {
        const roster = this.agent.prompter?.model_selection;
        if (!roster?.enabled) return '';
        this.failed = [...this.failed, { objective, model }].slice(-KEPT);
        const times = this.failed.filter(job => job.model === model && this.same(job.objective, objective)).length;
        if (times < ENOUGH) return '';
        const now = strength(roster.models.find(entry => entry.id === model));
        const stronger = roster.models.filter(entry => entry.enabled !== false && entry.id !== model && strength(entry) > (now ?? -Infinity) && strength(entry) !== null)
            .sort((a, b) => strength(b) - strength(a)).slice(0, 3);
        if (!stronger.length) return '';
        const scored = entry => `${entry.id} (${Object.entries(entry.scores).map(([what, score]) => `${what} ${score}`).join(', ')})`;
        return `\nThis job has failed ${times} times on ${model ? `the model ${model}` : 'the usual Task model'}. Models with higher scores: ${stronger.map(scored).join('; ')}. `
            + 'To try it on one of them, name it as directTask\'s model.';
    }
}

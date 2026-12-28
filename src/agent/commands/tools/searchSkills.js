import BaseTool from "../base_tool.js";
import CommandProperty from "../property.js";
import { toolResult } from "../../tool_result.js";

class SearchSkillsTool extends BaseTool {
    constructor() {
        super(
            "searchSkills",
            "Search the skill library for available bot functions and their documentation. Use this to find the right API calls for a task.",
            [
                new CommandProperty("query", "The search query describing the skill or capability you need.", "string", true),
                new CommandProperty("num_results", "Number of results to return (default 5).", "integer", false)
            ],
            false
        );
    }

    async execute(agent, query, num_results) {
        const topK = num_results || 5;
        try {
            const docs = await agent.prompter.skill_libary.getRelevantSkillDocs(query, topK);
            if (!docs || docs.trim().length === 0) {
                return `No skill docs found for "${query}".`;
            }
            // The docs tell of errors and failures of their own, which are not this search's.
            return toolResult('ok', `Skill library results for "${query}":\n${docs}`);
        } catch (error) {
            return toolResult('failed', `Skill search failed: ${error.message}`);
        }
    }
}

export default SearchSkillsTool;

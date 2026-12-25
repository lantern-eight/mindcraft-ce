// SPDX-License-Identifier: CC0-1.0
// Whether something said to the bot is an order, told from how it begins: "come here", "andy can you get me some wood".
// Plain words and no model, since it is asked before the Brain has read the message and a mistake costs a moment only.
import { ORDER_VERBS } from '../../utils/order_verbs.js';

const LEAD_INS = new Set(('hey hi hello yo ok okay alright now then so and also please pls just quick quickly no yes yeah nice good great thanks '
    + 'can could would will you u i we need want to lets let us').split(' '));

/** @returns {boolean} whether any line of it is one */
export function soundsLikeAnOrder(text, name) {
    return String(text).split('\n').some(line => {
        const words = line.toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}_]+/u).filter(word => word && word !== name.toLowerCase());
        return ORDER_VERBS.has(words.find(word => !LEAD_INS.has(word)));
    });
}

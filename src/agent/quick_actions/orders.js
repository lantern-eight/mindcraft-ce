// SPDX-License-Identifier: CC0-1.0
// Whether something said to the bot is an order, told from how it begins: "come here", "andy can you get me some wood".
// Plain words and no model, since it is asked before the Brain has read the message and a mistake costs a moment only.

const LEAD_INS = new Set(('hey hi hello yo ok okay alright now then so and also please pls just quick quickly no yes yeah nice good great thanks '
    + 'can could would will you u i we need want to lets let us').split(' '));
const VERBS = new Set(('go come follow stay wait stop hold halt get bring give fetch grab take hand drop put make craft mine dig build chop cut collect gather find look search explore '
    + 'kill fight attack defend protect guard help eat drink sleep wake equip wear use place plant harvest farm sow cook smelt open close light fill empty sort store clean pick throw break '
    + 'move turn run walk swim climb jump sit stand leave return hide switch start try keep continue finish trade enchant repair fix tame breed feed shear milk ride catch fish hunt tell say ask show').split(' '));

/** @returns {boolean} whether any line of it is one */
export function soundsLikeAnOrder(text, name) {
    return String(text).split('\n').some(line => {
        const words = line.toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}_]+/u).filter(word => word && word !== name.toLowerCase());
        return VERBS.has(words.find(word => !LEAD_INS.has(word)));
    });
}

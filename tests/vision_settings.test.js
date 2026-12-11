import test from 'node:test';
import assert from 'node:assert/strict';
import { visionSettings } from '../src/agent/vision/vision_settings.js';

test('vision settings use global defaults and allow per-bot overrides including zero', () => {
    const global = {max_context_images: 3, vision_image_width: 640, vision_image_height: 480, vision_image_quality: 75};
    assert.deepEqual(visionSettings({}, global), {buildingTools:false, nativeVision:false, maxContextImages:3, width:640, height:480, quality:75});
    assert.deepEqual(visionSettings({max_context_images:0, vision_image_width:1024}, global),
        {buildingTools:false, nativeVision:false, maxContextImages:0, width:1024, height:480, quality:75});
    assert.deepEqual(visionSettings(), {buildingTools:false, nativeVision:false, maxContextImages:4, width:800, height:512, quality:85});
    assert.equal(visionSettings({}, {native_vision:true}).nativeVision, false);
    assert.equal(visionSettings({}, {allow_vision:true,native_vision:true}).nativeVision, true);
    assert.equal(visionSettings({native_vision:false}, {allow_vision:true,native_vision:true}).nativeVision, false);
    assert.equal(visionSettings({native_vision:true}, {allow_vision:true,native_vision:false}).nativeVision, true);
    assert.equal(visionSettings({native_vision:true}, {allow_vision:false}).nativeVision, false);
});

test('native vision is off while fair play limits sight: its camera draws dark places lit', () => {
    const on = {allow_vision:true, native_vision:true};
    assert.equal(visionSettings({}, {...on, fair_play:'strict'}).nativeVision, false);
    assert.equal(visionSettings({fair_play:'strict'}, on).nativeVision, false, 'a profile turning fair play on');
    assert.equal(visionSettings({fair_play:'off'}, {...on, fair_play:'strict'}).nativeVision, true, 'a profile turning it off');
    assert.equal(visionSettings({}, {...on, fair_play:'custom', fair_play_custom:{sight:'all'}}).nativeVision, true, 'sight all holds nothing back');
    assert.equal(visionSettings({}, {...on, fair_play:'custom', fair_play_custom:{fov_degrees:360}}).nativeVision, false);
    assert.equal(visionSettings({}, {...on, fair_play:'nonsense'}).nativeVision, false);
    assert.equal(visionSettings({}, {...on, fair_play:'strict', building_tools:true}).buildingTools, true, 'building tools are not the camera');
});

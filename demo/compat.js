import {EngineRenderer} from '../src/renderer.js';

// Plain HTTP on a LAN lacks AudioWorklet. Keep main-thread audio demo-only.
export function createCompatNode(context, physics, controls) {
    if (!context.createScriptProcessor) throw Error('Open over HTTPS for audio on this browser.');
    const node = context.createScriptProcessor(2048, 0, 2);
    const renderer = new EngineRenderer(physics, controls, context.sampleRate);
    const report = data => node.port.onmessage?.({data});
    node.port = {
        postMessage(data) {
            renderer.message(data);
            if (!data) node.onaudioprocess = null;
        }
    };
    node.onaudioprocess = ({outputBuffer}) => {
        renderer.render([outputBuffer.getChannelData(0), outputBuffer.getChannelData(1)], report);
    };
    return node;
}

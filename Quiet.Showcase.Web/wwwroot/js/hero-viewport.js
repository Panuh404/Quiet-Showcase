import {
    Color, ExtrudeGeometry, GridHelper, HemisphereLight, Mesh, Spherical,
    MeshStandardMaterial, PerspectiveCamera, RenderPipeline, Scene, Shape, WebGPURenderer,
} from '../vendor/three/three.webgpu.js';

import { emissive, mrt, output, pass } from '../vendor/three/three.tsl.js';
import { bloom } from '../vendor/three/BloomNode.js';

customElements.define('quiet-viewport', class extends HTMLElement
{
    connectedCallback()
    {
        const controller = new AbortController();
        this.controller = controller;
        renderPreview(this, controller.signal);
    }

    disconnectedCallback()
    {
        this.controller?.abort();
    }
});

async function renderPreview(stage, signal)
{
    const canvas = stage.querySelector('canvas');
    const fallback = stage.querySelector('.viewport-object');
    const renderer = new WebGPURenderer({ canvas, antialias: true });

    try
    {
        await renderer.init();
        if (signal.aborted)
        {
            await renderer.dispose();
            return;
        }
    }
    catch (error)
    {
        console.warn('Quiet viewport could not start 3D rendering.', error);
        return;
    }

    const scene = new Scene();
    scene.background = new Color(0x101925);
    const camera = new PerspectiveCamera(38, 1, 0.1, 30);
    camera.position.set(3, 2.6, 6);

    const logo = new Mesh(
        createLogoGeometry(),
        new MeshStandardMaterial({
            color: 0x4d99ff,
            roughness: 0.36,
            metalness: 0.1,
            emissive: 0x4d99ff,
            emissiveIntensity: 0.65,
        }),
    );
    logo.position.y = 1.4;
    camera.lookAt(logo.position);

    const grid = new GridHelper(12, 24, 0x5579a5, 0x283b53);
    scene.add(logo, grid, new HemisphereLight(0xdce9ff, 0x28394c, 2.4));

    const glow = renderer.backend.isWebGPUBackend ? createLogoBloom(renderer, scene, camera) : null;
    const renderFrame = glow ? glow.render : () => renderer.render(scene, camera);

    const orbit = new Spherical().setFromVector3(
        camera.position.clone().sub(logo.position),
    );
    let drag = null;

    function moveCamera(horizontal, vertical) {
        orbit.theta += horizontal;
        orbit.phi = Math.max(Math.PI / 12, Math.min(17 * Math.PI / 36, orbit.phi + vertical));

        camera.position.setFromSpherical(orbit).add(logo.position);
        camera.lookAt(logo.position);
        renderFrame();
    }

    const resize = new ResizeObserver(() => {
        const { clientWidth: width, clientHeight: height } = stage;
        if (!width || !height) return;

        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
        renderFrame();

        fallback.hidden = true;
        canvas.hidden = false;
    });

    canvas.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || drag) return;

        canvas.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }, { signal });

    canvas.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId) return;

        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        drag.x = event.clientX;
        drag.y = event.clientY;
        moveCamera(-dx * 0.008, -dy * 0.008);
    }, { signal });

    canvas.addEventListener('lostpointercapture', event => {
        if (drag?.id === event.pointerId) drag = null;
    }, { signal });

    const arrowMovement = new Map([
        ['ArrowLeft', [-0.12, 0]],
        ['ArrowRight', [0.12, 0]],
        ['ArrowUp', [0, -0.12]],
        ['ArrowDown', [0, 0.12]],
    ]);

    canvas.addEventListener('keydown', event => {
        const movement = arrowMovement.get(event.key);
        if (!movement || event.altKey || event.ctrlKey || event.metaKey) return;

        event.preventDefault();
        moveCamera(...movement);
    }, { signal });

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    resize.observe(stage);

    signal.addEventListener('abort', () => {
        resize.disconnect();
        canvas.hidden = true;
        fallback.hidden = false;

        logo.geometry.dispose();
        logo.material.dispose();
        grid.dispose();
        glow?.dispose();
        renderer.dispose().catch(console.warn);
    }, { once: true });
}

function createLogoGeometry() {
    const x = pixel => (pixel - 512) / 256;
    const y = pixel => (512 - pixel) / 256;

    const frame = new Shape();
    frame.moveTo(x(208), y(208));
    frame.lineTo(x(752), y(208));
    frame.bezierCurveTo(x(787.35), y(208), x(816), y(236.65), x(816), y(272));
    frame.lineTo(x(816), y(608));
    frame.lineTo(x(704), y(608));
    frame.lineTo(x(704), y(320));
    frame.lineTo(x(320), y(320));
    frame.lineTo(x(320), y(704));
    frame.lineTo(x(608), y(704));
    frame.lineTo(x(608), y(816));
    frame.lineTo(x(208), y(816));
    frame.closePath();

    const center = new Shape();
    center.moveTo(x(416), y(416));
    center.lineTo(x(608), y(416));
    center.lineTo(x(608), y(608));
    center.lineTo(x(416), y(608));
    center.closePath();

    const tail = new Shape();
    tail.moveTo(x(608), y(608));
    tail.lineTo(x(704), y(608));
    tail.lineTo(x(816), y(720));
    tail.lineTo(x(816), y(816));
    tail.lineTo(x(720), y(816));
    tail.lineTo(x(608), y(704));
    tail.closePath();

    return new ExtrudeGeometry([frame, center, tail], {
        depth: 0.26,
        bevelEnabled: true,
        bevelSize: 0.016,
        bevelThickness: 0.022,
        bevelOffset: -0.02,
        bevelSegments: 3,
        curveSegments: 8,
    }).center();
}

function createLogoBloom(renderer, scene, camera)
{
    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, emissive }));

    const sceneColor = scenePass.getTextureNode('output');
    const emissiveColor = scenePass.getTextureNode('emissive');
    const logoBloom = bloom(emissiveColor, 0.6, 0.3, 0.05);
    const pipeline = new RenderPipeline(renderer, sceneColor.add(logoBloom));

    return {
        render: () => pipeline.render(),
        dispose()
        {
            pipeline.dispose();
            logoBloom.dispose();
            scenePass.dispose();
        },
    };
}

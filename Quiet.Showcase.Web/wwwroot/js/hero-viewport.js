import {
    Color, ExtrudeGeometry, GridHelper, HemisphereLight, Mesh,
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
    const status = stage.closest('figure').querySelector('[data-renderer]');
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

    const motionButton = stage.closest('figure').querySelector('[data-motion-toggle]');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const radius = Math.hypot(camera.position.x, camera.position.z);
    let angle = Math.atan2(camera.position.x, camera.position.z);
    let visible = false;
    let paused = false;
    let frameId = null;
    let previousTime = null;

    function drawOrbit(now)
    {
        const seconds = previousTime === null ? 0 : Math.min((now - previousTime) / 1000, 0.1);
        previousTime = now;

        angle += seconds * 0.22;
        camera.position.x = Math.sin(angle) * radius;
        camera.position.z = Math.cos(angle) * radius;
        camera.lookAt(logo.position);
        renderFrame();

        frameId = requestAnimationFrame(drawOrbit);
    }

    function stopOrbit()
    {
        if (frameId !== null) {
            cancelAnimationFrame(frameId);
            frameId = null;
        }

        previousTime = null;
    }

    function syncOrbit()
    {
        motionButton.hidden = canvas.hidden || reducedMotion.matches;
        const shouldAnimate = !motionButton.hidden && !paused && visible && !document.hidden;

        if (!shouldAnimate) {
            stopOrbit();
        }
        else if (frameId === null) {
            frameId = requestAnimationFrame(drawOrbit);
        }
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
        status.textContent = renderer.backend.isWebGPUBackend ? '· WebGPU' : '· WebGL 2';
        syncOrbit();
    });

    const visibility = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        syncOrbit();
    });

    motionButton.addEventListener('click', () => {
        paused = !paused;
        motionButton.textContent = paused ? 'Resume motion' : 'Pause motion';
        syncOrbit();
    }, { signal });

    reducedMotion.addEventListener('change', syncOrbit, { signal });
    document.addEventListener('visibilitychange', syncOrbit, { signal });

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    resize.observe(stage);
    visibility.observe(stage);

    signal.addEventListener('abort', () => {
        stopOrbit();
        visibility.disconnect();
        resize.disconnect();
        motionButton.hidden = true;
        motionButton.textContent = 'Pause motion';
        canvas.hidden = true;
        fallback.hidden = false;
        status.textContent = '';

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

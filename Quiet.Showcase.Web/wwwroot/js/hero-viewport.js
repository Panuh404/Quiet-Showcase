import {
    BoxGeometry, Color, GridHelper, HemisphereLight, Mesh,
    MeshStandardMaterial, PerspectiveCamera, Scene, WebGPURenderer,
} from '../vendor/three/three.webgpu.js';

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
    camera.position.set(4, 3, 5);
    camera.lookAt(0, 0.6, 0);

    const cube = new Mesh(
        new BoxGeometry(1.4, 1.4, 1.4),
        new MeshStandardMaterial({ color: 0x659eff, roughness: 0.5 }),
    );
    cube.position.y = 0.7;

    const grid = new GridHelper(12, 24, 0x5579a5, 0x283b53);
    scene.add(cube, grid, new HemisphereLight(0xdce9ff, 0x28394c, 2.4));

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
        camera.lookAt(0, 0.6, 0);
        renderer.render(scene, camera);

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
        renderer.render(scene, camera);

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

        cube.geometry.dispose();
        cube.material.dispose();
        grid.dispose();
        renderer.dispose().catch(console.warn);
    }, { once: true });
}
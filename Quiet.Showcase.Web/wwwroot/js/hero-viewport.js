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
    });

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    resize.observe(stage);

    signal.addEventListener('abort', () => {
        resize.disconnect();
        cube.geometry.dispose();
        cube.material.dispose();
        grid.dispose();
        renderer.dispose().catch(console.warn);
    }, { once: true });
}
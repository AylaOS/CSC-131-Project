/* 
   Standalone camera page for the Waste Collection Survey.
   Photos are temporarily stored using PhotoStorage (IndexedDB).
*/

(function () {
  "use strict";

  const MAX_PHOTOS = 3;
  const MAX_SIDE = 1600;
  const QUALITY = 0.85;

  const $ = id => document.getElementById(id);

  const video = $("camera-video");
  const review = $("camera-review");
  const titleEl = $("cam-title");
  const errorEl = $("cam-error");
  const thumbsEl = $("cam-thumbs");

  const cancelBtn = $("cam-cancel");
  const shootBtn = $("cam-shoot");
  const switchBtn = $("cam-switch");
  const retakeBtn = $("cam-retake");
  const deleteBtn = $("cam-delete");
  const anotherBtn = $("cam-another");
  const acceptBtn = $("cam-accept");

  if (!video || !PhotoStorage) return;

  let stream = null;
  let facing = "environment";
  let hasManyCameras = false;

  // Photos currently being edited.
  let drafts = [];

  // Selected photo, or null when showing the live camera.
  let selected = null;

  // Photo index being retaken.
  let retakeIndex = null;

  let dirty = false;
  let shooting = false;

  function showError(message) {
    errorEl.hidden = !message;
    errorEl.textContent = message || "";
  }

  function streamIsLive() {
    return Boolean(stream) &&
      stream.getTracks().some(track => track.readyState === "live");
  }

  function stopStream() {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }

    stream = null;
    video.srcObject = null;
  }

  async function startStream() {
    stopStream();

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera access is not supported.");
    }

    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      },
      audio: false
    });

    video.srcObject = stream;

    await video.play();

    await new Promise(resolve => {
        if (video.videoWidth && video.videoHeight) {
            resolve();
        } 
        else {
            video.addEventListener("loadedmetadata", resolve, {
                once: true
            });
        }
    });

    video.classList.toggle("mirror", facing === "user");

    try {
      const devices =
        await navigator.mediaDevices.enumerateDevices();

      hasManyCameras =
        devices.filter(d => d.kind === "videoinput").length > 1;

    } catch (error) {
      hasManyCameras = false;
    }
  }

  function renderThumbs(live) {
    thumbsEl.textContent = "";

    for (let i = 0; i < MAX_PHOTOS; i++) {
      const button = document.createElement("button");

      button.type = "button";
      button.className = "cam-thumb";

      if (drafts[i]) {
        button.dataset.index = String(i);

        button.setAttribute(
          "aria-label",
          `Check photo ${i + 1}`
        );

        const img = document.createElement("img");

        img.src = drafts[i].url;
        img.alt = "";

        button.appendChild(img);

        if (selected === i) {
          button.classList.add("on");
        }

      } else if (i === drafts.length) {
        button.dataset.add = "1";
        button.textContent = "+";

        button.setAttribute(
          "aria-label",
          "Take another photo"
        );

        if (live && retakeIndex === null) {
          button.classList.add("on");
        }

      } else {
        button.disabled = true;
      }

      thumbsEl.appendChild(button);
    }
  }

  function render() {
    const live = selected === null;

    video.hidden = !live;
    review.hidden = live;

    if (live) {
      titleEl.textContent = retakeIndex !== null
        ? `Retake photo ${retakeIndex + 1}`
        : `Photo ${drafts.length + 1} of ${MAX_PHOTOS}`;

    } else {
      review.src = drafts[selected].url;

      titleEl.textContent =
        `Check photo ${selected + 1} of ${drafts.length}`;
    }

    shootBtn.hidden = !live;

    switchBtn.hidden =
      !live || !hasManyCameras;

    retakeBtn.hidden = live;
    deleteBtn.hidden = live;

    anotherBtn.hidden =
      live || drafts.length >= MAX_PHOTOS;

    acceptBtn.disabled = drafts.length === 0;

    acceptBtn.textContent = drafts.length
      ? `Accept ${drafts.length} photo${drafts.length === 1 ? "" : "s"}`
      : "Accept photos";

    renderThumbs(live);
  }

  function showReview(index) {
    selected = index;
    retakeIndex = null;

    showError("");
    render();
  }

  async function goLive(retake) {
    selected = null;

    retakeIndex =
      retake === undefined ? null : retake;

    showError("");
    render();

    try {
      if (!streamIsLive()) {
        await startStream();
      }

      render();

    } catch (error) {
      showError(
        "Couldn't open the camera. Check your browser's camera permissions and try again."
      );
    }
  }

  function shoot() {
    if (
      shooting ||
      !streamIsLive() ||
      !video.videoWidth
    ) {
      return;
    }

    if (
      retakeIndex === null &&
      drafts.length >= MAX_PHOTOS
    ) {
      return;
    }

    shooting = true;

    const longest = Math.max(
      video.videoWidth,
      video.videoHeight
    );

    const scale = Math.min(1, MAX_SIDE / longest);

    const canvas = document.createElement("canvas");

    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);

    canvas.getContext("2d").drawImage(
      video,
      0,
      0,
      canvas.width,
      canvas.height
    );

    canvas.toBlob(blob => {
      shooting = false;

      if (!blob) {
        showError("Couldn't capture the photo. Try again.");
        return;
      }

      const file = new File(
        [blob],
        `photo-${Date.now()}.jpg`,
        {
          type: "image/jpeg",
          lastModified: Date.now()
        }
      );

      const item = {
        file,
        url: URL.createObjectURL(file)
      };

      let index;

      if (retakeIndex !== null) {
        URL.revokeObjectURL(drafts[retakeIndex].url);

        drafts[retakeIndex] = item;
        index = retakeIndex;

      } else {
        drafts.push(item);
        index = drafts.length - 1;
      }

      dirty = true;

      showReview(index);

    }, "image/jpeg", QUALITY);
  }

  function removeSelected() {
    if (selected === null) return;

    URL.revokeObjectURL(drafts[selected].url);

    drafts.splice(selected, 1);

    dirty = true;

    if (drafts.length === 0) {
      goLive(null);
      return;
    }

    showReview(
      Math.max(0, selected - 1)
    );
  }

  async function switchCamera() {
    facing =
      facing === "environment" ? "user" : "environment";

    try {
      await startStream();
      render();

    } catch (error) {
      showError("Couldn't switch cameras.");
    }
  }

  async function accept() {
    if (drafts.length === 0) return;

    try {
      acceptBtn.disabled = true;

      await PhotoStorage.savePhotos(
        drafts.map(photo => photo.file)
      );

      stopStream();

      window.location.href = "survey.html";

    } catch (error) {
      showError("Couldn't save the photos. Please try again.");
      acceptBtn.disabled = false;
    }
  }

  function cancel() {
    if (dirty) {
      const confirmed = window.confirm(
        "Discard your changes to the photos?"
      );

      if (!confirmed) return;
    }

    stopStream();

    window.location.href = "survey.html";
  }

  // Button events.

  shootBtn.addEventListener("click", shoot);

  switchBtn.addEventListener(
    "click",
    switchCamera
  );

  retakeBtn.addEventListener(
    "click",
    () => goLive(selected)
  );

  deleteBtn.addEventListener(
    "click",
    removeSelected
  );

  anotherBtn.addEventListener(
    "click",
    () => goLive(null)
  );

  acceptBtn.addEventListener(
    "click",
    accept
  );

  cancelBtn.addEventListener(
    "click",
    cancel
  );

  thumbsEl.addEventListener("click", event => {
    const button = event.target.closest("button");

    if (!button || button.disabled) return;

    if (button.dataset.index !== undefined) {
      showReview(Number(button.dataset.index));

    } else if (button.dataset.add) {
      goLive(null);
    }
  });

  // Stop the camera when leaving the page.

  window.addEventListener("pagehide", stopStream);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopStream();
    }
  });

  // Load previously accepted photos, if any.

  async function initialize() {
    try {
      const savedPhotos = await PhotoStorage.getPhotos();

      drafts = savedPhotos.map(file => ({
        file,
        url: URL.createObjectURL(file)
      }));

      if (drafts.length > 0) {
        showReview(0);
      } else {
        await goLive(null);
      }

    } catch (error) {
      showError("Couldn't load saved photos.");
    }
  }

  initialize();

})();
"""Coming into a video lesson with the camera and the microphone switched off."""


def enter_quietly(panel, timeout=15000):
    # A teacher and a returning pupil have a button for it. An invited pupil switches both off at the door.
    panel.locator("[data-quiet]:visible,[data-later]:visible").first.wait_for(timeout=timeout)
    if panel.locator("[data-later]").is_visible():
        for name in ("camera", "mic"):
            button = panel.locator(f"[data-{name}]")
            if button.get_attribute("aria-pressed") == "true":
                button.click(timeout=timeout)
        panel.locator("[data-join]").click(timeout=timeout)
    else:
        panel.locator("[data-quiet]").click(timeout=timeout)

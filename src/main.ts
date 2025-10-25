/**
 * Inside this file you will use the classes and functions from rx.js
 * to add visuals to the svg element in index.html, animate them, and make them interactive.
 *
 * Study and complete the tasks in observable exercises first to get ideas.
 *
 * Course Notes showing Asteroids in FRP: https://tgdwyer.github.io/asteroids/
 *
 * You will be marked on your functional programming style
 * as well as the functionality that you implement.
 *
 * Document your code!
 */

import "./style.css";

import { fromEvent, interval, merge, Observable, timer } from "rxjs";
import { map, filter, scan, takeWhile, switchMap } from "rxjs/operators";
import * as Tone from "tone";
import { SampleLibrary } from "./tonejs-instruments";

/**
 * A random number generator which provides two pure functions
 * `hash` and `scaleToRange`.  Call `hash` repeatedly to generate the
 * sequence of hashes.
 * 
 * From: Week 4 Applied
 */
abstract class RNG {
    // LCG using GCC's constants
    private static m = 0x80000000; // 2**31
    private static a = 1103515245;
    private static c = 12345;

    /**
     * Call `hash` repeatedly to generate the sequence of hashes.
     * @param seed
     * @returns a hash of the seed
     */
    public static hash = (seed: number) => (RNG.a * seed + RNG.c) % RNG.m;

    /**
     * Takes hash value and scales it to the range [-1, 1]
     */
    public static scale = (hash: number) => (2 * hash) / (RNG.m - 1) - 1;
}

/** Constants */

const Viewport = {
    CANVAS_WIDTH: 200,
    CANVAS_HEIGHT: 400,
} as const;

const Constants = {
    TICK_RATE_MS: 500,
    SONG_NAME: "RockinRobin",
} as const;

const Note = {
    RADIUS: 0.07 * Viewport.CANVAS_WIDTH,
    TAIL_WIDTH: 10,
};

const STATIC_CY = 350;

const TOLERANCE = 10;

/** User input */

type Key = "KeyH" | "KeyJ" | "KeyK" | "KeyL";

type Event = "keydown" | "keyup" | "keypress";

/** State processing */

type State = Readonly<{
    gameEnd: boolean;
    note: ReadonlyArray<NoteData>;
    combo: number;
    score: number;
    consecutiveHits: number;
}>;

const initialState: State = {
    gameEnd: false,
    note: [],
    combo: 1,
    score: 0,
    consecutiveHits: 0,
} as const;

type NoteData = Readonly<{
    user_played: boolean;
    instrument_name: string;
    velocity: number;
    pitch: number;
    start: number;
    end: number;
}>;

/** Utility functions */

/**
 * Updates the state by proceeding with one time step.
 *
 * @param s Current state
 * @returns Updated state
 */
const tick = (s: State) => s;

/** Rendering (side effects) */

/**
 * Displays a SVG element on the canvas. Brings to foreground.
 * @param elem SVG element to display
 */
const show = (elem: SVGElement) => {
    elem.setAttribute("visibility", "visible");
    elem.parentNode!.appendChild(elem);
};

/**
 * Hides a SVG element on the canvas.
 * @param elem SVG element to hide
 */
const hide = (elem: SVGElement) =>
    elem.setAttribute("visibility", "hidden");

/**
 * Creates an SVG element with the given properties.
 *
 * See https://developer.mozilla.org/en-US/docs/Web/SVG/Element for valid
 * element names and properties.
 *
 * @param namespace Namespace of the SVG element
 * @param name SVGElement name
 * @param props Properties to set on the SVG element
 * @returns SVG element
 */
const createSvgElement = (
    namespace: string | null,
    name: string,
    props: Record<string, string> = {},
) => {
    const elem = document.createElementNS(namespace, name) as SVGElement;
    Object.entries(props).forEach(([k, v]) => elem.setAttribute(k, v));
    return elem;
};

/**
 * Parses a CSV string into an array of NoteData objects.
 *
 * This function expects the CSV string to have a header row which is ignored.
 * The CSV rows are expected to have the following columns: user_played, 
 * instrument_name, velocity, pitch, start, end.
 *
 * @param csv CSV string to parse
 * @returns Array of NoteData objects
 */
const parseCSV = (csv: string): NoteData[] =>
    csv.trim().split('\n').slice(1)
        .map(row => {
            const [user_played, instrument_name, velocity, pitch, start, end] 
            = row.split(',');
            return {
                user_played: user_played === 'True',
                instrument_name,
                velocity: parseInt(velocity),
                pitch: parseInt(pitch),
                start: parseFloat(start),
                end: parseFloat(end),
            };
        });

const notePositions = new Map<string, number>();  

/**
 * Creates an SVG circle element for a note and appends it to the specified SVG element.
 *
 * The circle is positioned based on the note's pitch and is styled with a 
 * gradient color based on their column.
 *
 * @param svg SVG element to append the circle to
 * @param note NoteData object containing information for the note
 * @param id Unique identifier for the circle element
 * @returns The created SVG circle element
 */
const createNoteCircle = (svg: SVGElement, note: NoteData, id: string) => {
    const columnPositions = ["20%", "40%", "60%", "80%"];
    const colors = [
        "url(#greenGradient)", 
        "url(#redGradient)", 
        "url(#blueGradient)", 
        "url(#yellowGradient)"
    ];
    const columnIndex = note.pitch % 4;

    const circle = createSvgElement(svg.namespaceURI, "circle", {
        r: `${Note.RADIUS}`,
        cx: columnPositions[columnIndex],
        cy: `-${Note.RADIUS}`, // Start above the canvas
        style: `fill: ${colors[columnIndex]}`,
        class: "shadow",
        id
    });

    svg.appendChild(circle);
    return circle;
};

/**
 * Creates an observable that emits animation events for a note.
 *
 * The observable starts emitting values after a delay corresponding to the 
 * note's start time.
 * The emitted values represent the vertical position (cy) of the note as it 
 * moves down the screen.
 *
 * @param noteData NoteData object containing start time and other note information
 * @returns Observable emitting vertical positions of the note
 */
const createAnimation$ = (noteData: NoteData): Observable<number> => {
    const startDelay$ = timer(noteData.start * 1000)
    
    const animation$ = interval(14).pipe(
        map((tick) => tick * 2),
        takeWhile(cy => cy <= Viewport.CANVAS_HEIGHT)
    );

    return startDelay$.pipe(
        switchMap(() => animation$)
    );
};

/**
 * Animates an array of notes by creating circles for each note and updating their 
 * positions over time.
 *
 * For each note, a circle is created and appended to the SVG element. 
 * The circle's vertical position is updated based on the animation observable, 
 * and the circle is hidden when it reaches the bottom of the canvas.
 *
 * @param svg SVG element to which the note circles are appended
 * @param notes Array of NoteData objects to animate
 */
const animateNotes = (svg: SVGElement, notes: NoteData[]) => {
    notes.forEach((note, index) => {
        const id = `note-${index}`;
        const circle = createNoteCircle(svg, note, id);

        createAnimation$(note).subscribe({
            next: (cy) => {
                // setAttribute is impure but allowed if it is within subscribe calls according to:
                // https://edstem.org/au/courses/16784/discussion/2159533
                circle.setAttribute("cy", String(cy));
                notePositions.set(id, cy);
            },
            complete: () => {
                hide(circle);
                notePositions.delete(id);
            }
        });
    });
};

/**
 * Plays a note using the given samples.
 * 
 * @param note NoteData object containing note details
 * @param samples Dictionary of instrument samples
 * 
 * From: midi_example.ts
 */
const playNote = (note: NoteData, samples: { [key: string]: Tone.Sampler }) => {
    const { instrument_name, pitch, end, start, velocity } = note;
    samples[instrument_name].triggerAttackRelease(
        Tone.Frequency(pitch, "midi").toNote(),
        end - start,
        undefined,
        (velocity / 127) * 0.1
    );
};

/**
 * Plays notes automatically that are not meant to be played by the user.
 * 
 * @param notes Array of NoteData objects.
 * @param samples Dictionary of instrument samples.
 * @param delay The delay before the automatic notes start playing, in milliseconds.
 */
const playAutomaticNotes = (
    notes: NoteData[], 
    samples: { [key: string]: Tone.Sampler },
    delay: number
) => {
    // Filter for notes that are not meant to be played by the user
    notes.filter(note => !note.user_played)
        .forEach(note => {
        timer(note.start * 1000 + delay).subscribe(() => {
            playNote(note, samples);
        });
    });
};

/**
 * Plays random notes using the given samples.
 * 
 * The pitch and velocity is randomized between 0 and 127, and the duration is 
 * randomized between 0 and 0.5 seconds.
 * 
 * @param samples Dictionary of instrument samples
 */
const playRandomNotes = (samples: { [key: string]: Tone.Sampler }) => {
    // Date.now() is impure but allowed according to: 
    // https://edstem.org/au/courses/16784/discussion/2183559
    const seed = Date.now();
    
    // Function to generate a random integer within a range
    const randomInt = (min: number, max: number) => {
        const hash = RNG.hash(seed);
        const scaled = RNG.scale(hash);
        return Math.floor(min + (scaled + 1) / 2 * (max - min + 1));
    };

    // Function to generate a random float within a range
    const randomFloat = (min: number, max: number) => {
        const hash = RNG.hash(seed);
        const scaled = RNG.scale(hash);
        return min + (scaled + 1) / 2 * (max - min);
    };

    const pitch = randomInt(0, 127);
    const duration = randomFloat(0, 0.5);
    const velocity = randomInt(0, 127);
    
    const note: NoteData = {
        user_played: false,
        instrument_name: "trombone",
        velocity: velocity,
        pitch,
        start: 0,
        end: duration
    };
    playNote(note, samples);
};

/**
 * Checks if the given cy value is within the tolerance range of the static cy position.
 *
 * @param cy The current vertical position (cy) of the generated circle (note)
 * @returns True if within the tolerance range, otherwise false
 */
const hit = (cy: number): boolean => 
  Math.abs(cy - STATIC_CY) <= TOLERANCE;

/**
 * Returns the x position (column) of the note based on its pitch.
 * 
 * @param pitch The pitch of the note.
 * @returns The x position corresponding to the note's column.
 */
const getNoteColumn = (pitch: number): number => {
    const columnIndex = pitch % 4;
    return parseInt(columnMap[Object.keys(columnMap)[columnIndex] as Key].x.toString());
};

/**
 * Updates the game state based on whether a note was hit or missed.
 * 
 * The combo multiplier increases by 0.2 for every 10 consecutive hits, maximum is 2x.
 * 
 * @param s The current game state, which includes the score, consecutive hits, and combo multiplier.
 * @param isHit A boolean indicating whether the note was hit (`true`) or missed (`false`).
 * @returns The updated game state with modified score, consecutive hits, and combo multiplier.
 */
const updateScore = (s: State, isHit: boolean): State => {
    const newState = { ...s };

    if (isHit) {
        newState.consecutiveHits += 1;
        
        const newCombo = Math.min(1 + Math.floor(s.consecutiveHits / 10) * 0.2, 2);
        newState.combo = newCombo;

        newState.score = Math.floor(newState.score + newState.combo);
    } else {
        newState.consecutiveHits = 0;
        newState.combo = 1;
    }

    return newState;
};

/**
 * Handles the logic for playing notes and updating the game state based on key presses.
 * 
 * @param keyPress$ An observable emitting key press events with column positions.
 * @param notes An array of `NoteData` objects representing the notes to be played.
 * @param samples An object mapping note identifiers to `Tone.Sampler` instances for 
 *                 playing note sounds.
 * @param s The current game state, including score and combo multiplier.
 * @param scoreText The HTML element used to display the current score.
 * @param multiplier The HTML element used to display the current combo multiplier.
 */
const playNotesForKeyPress = (
    keyPress$: Observable<{ x: number; y: number }>,
    notes: NoteData[],
    samples: { [key: string]: Tone.Sampler },
    s: State,
    scoreText: HTMLElement,
    multiplier: HTMLElement
) => {
    keyPress$.subscribe(({ x }) => {
        // Filter note positions by the corresponding column (x value)
        const columnNotes = Array.from(notePositions.entries()).filter(
            ([noteId]) => {
                const noteIndex = parseInt(noteId.split('-')[1], 10);
                const note = notes[noteIndex];
                const noteX = getNoteColumn(note.pitch);

                // Check if the note's x value matches the pressed key's column x value
                return noteX === x;
            }
        );
        const hitNotes = columnNotes.filter(([_, cy]) => hit(cy));

        if (hitNotes.length > 0) {
            hitNotes.forEach(([noteId]) => {
                const noteIndex = parseInt(noteId.split('-')[1], 10);
                const note = notes[noteIndex];

                if (note && note.user_played) {
                    playNote(note, samples);

                    const element = document.getElementById(noteId);
                    if (element instanceof SVGElement) {
                        hide(element);
                        notePositions.delete(noteId);
                    }
                }
                s = updateScore(s, true);
            });
        } else {
            // Reset combo if wrong key is pressed
            s = updateScore(s, false);
            playRandomNotes(samples);
        }
        scoreText.textContent = `${s.score}`;
        multiplier.textContent = `${s.combo}`;
    });
};

/**
 * Mapping of keyboard keys to their corresponding positions on the screen.
 * 
 * - `KeyH`: Maps to the leftmost column ('Green' column at x: 20%)
 * - `KeyJ`: Maps to the second column ('Red' column at x: 40%)
 * - `KeyK`: Maps to the third column ('Blue' column at x: 60%)
 * - `KeyL`: Maps to the rightmost column ('Yellow' column at x: 80%)
 */
const columnMap: Record<Key, { x: number; y: number }> = {
    KeyH: { x: 20, y: 350 },
    KeyJ: { x: 40, y: 350 },
    KeyK: { x: 60, y: 350 },
    KeyL: { x: 80, y: 350 }
};

/**
 * This is the function called on page load. Your main game loop
 * should be called here.
 */
export function main(csvContents: string, samples: { [key: string]: Tone.Sampler }) {
    const parsedNotes = parseCSV(csvContents);
    const userNotes = parsedNotes.filter(note => note.user_played);
    const automaticNotes = parsedNotes.filter(note => !note.user_played);

    // Canvas elements
    const svg 
        = document.querySelector("#svgCanvas") as SVGGraphicsElement & HTMLElement;
    const preview 
        = document.querySelector("#svgPreview",) as SVGGraphicsElement & HTMLElement;
    const gameover 
        = document.querySelector("#gameOver") as SVGGraphicsElement & HTMLElement;
    const container 
        = document.querySelector("#main") as HTMLElement;

    svg.setAttribute("height", `${Viewport.CANVAS_HEIGHT}`);
    svg.setAttribute("width", `${Viewport.CANVAS_WIDTH}`);

    // Text fields
    const multiplier 
        = document.querySelector("#multiplierText") as HTMLElement;
    const scoreText 
        = document.querySelector("#scoreText") as HTMLElement;
    const highScoreText 
        = document.querySelector("#highScoreText",) as HTMLElement;

    animateNotes(svg, userNotes);

    const delay = 2350; // 2.35s
    playAutomaticNotes(automaticNotes, samples, delay);

    /** User input */

    const key$ = fromEvent<KeyboardEvent>(document, "keypress");

    const fromKey = (keyCode: Key) =>
        key$.pipe(
            filter(({ code }) => code === keyCode),
            map(() => columnMap[keyCode])
        );
        
    const keyPress$ = merge(    // From: Week 4 Applied
        fromKey("KeyH"),
        fromKey("KeyJ"),
        fromKey("KeyK"),
        fromKey("KeyL")
    );

    playNotesForKeyPress(keyPress$, userNotes, samples, initialState, scoreText, multiplier);

    /** Determines the rate of time steps */
    const tick$ = interval(Constants.TICK_RATE_MS);

    const source$ = tick$
        .pipe(scan((s: State) => {
            // Update the state based on your logic
            return {
              ...s,  // Spread the existing state
              gameEnd: false, // Update other properties as needed
              // If you have any other updates to the state, apply them here
            };
          }, initialState))
        .subscribe((s: State) => {
            if (s.gameEnd) {
                show(gameover);
            } else {
                hide(gameover);
            }
        });
}

// The following simply runs your main function on window load.  Make sure to leave it in place.
// You should not need to change this, beware if you are.
if (typeof window !== "undefined") {
    // Load in the instruments and then start your game!
    const samples = SampleLibrary.load({
        instruments: [
            "bass-electric",
            "violin",
            "piano",
            "trumpet",
            "saxophone",
            "trombone",
            "flute",
        ], // SampleLibrary.list,
        baseUrl: "samples/",
    });

    const startGame = (contents: string) => {
        document.body.addEventListener(
            "mousedown",
            function () {
                main(contents, samples);
            },
            { once: true },
        );
    };

    const { protocol, hostname, port } = new URL(import.meta.url);
    const baseUrl = `${protocol}//${hostname}${port ? `:${port}` : ""}`;

    Tone.ToneAudioBuffer.loaded().then(() => {
        for (const instrument in samples) {
            samples[instrument].toDestination();
            samples[instrument].release = 0.5;
            samples[instrument].volume.value = -20; // Adjust dB value from ChatGPT
        }

        fetch(`${baseUrl}/assets/${Constants.SONG_NAME}.csv`)
            .then((response) => response.text())
            .then((text) => startGame(text))
            .catch((error) =>
                console.error("Error fetching the CSV file:", error),
            );
        
    });
}

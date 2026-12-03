import path from "node:path";
import { fileURLToPath } from "node:url";
import { count } from "drizzle-orm";
import { getDefaultBirthdateForMonths } from "../lib/age";
import { getDb, type AppDatabase } from "./index";
import { activities, children, type NewActivity } from "./schema";

type SeedActivityInput = Omit<NewActivity, "id" | "createdAt" | "isActive">;

export const SEED_ACTIVITIES: SeedActivityInput[] = [
  // =========================================================================
  // QUICK (15–30 min) — 9 activities
  // =========================================================================
  {
    slug: "sink-water-pouring-station",
    title: "Sink Water Pouring Station",
    description:
      "Pull a sturdy learning tower or step stool to the kitchen sink with a trickle of warm water, two plastic cups, a funnel, and a silicone whisk.",
    whyItFits:
      "22-month-olds love cause-and-effect water play and pouring builds wrist control and focus with almost zero setup.",
    timeBucket: "quick",
    minAgeMonths: 14,
    maxAgeMonths: 36,
    setting: "indoor",
    energyLevel: "calm",
    prepMinutes: 2,
    materialsJson: JSON.stringify([
      "Step stool or learning tower",
      "Plastic measuring cups",
      "Funnel or strainer",
      "Dish towel on floor",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["water", "sensory", "fine-motor", "independent"]),
  },
  {
    slug: "painters-tape-truck-roads",
    title: "Painter's Tape Truck Roads",
    description:
      "Stick two long strips of blue painter's tape across the living room floor with a roundabout and parking bays for toy trucks and diggers.",
    whyItFits:
      "Turns everyday floor space into an instant world for vehicle-loving toddlers and encourages squatting, cruising, and sound effects.",
    timeBucket: "quick",
    minAgeMonths: 15,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "moderate",
    prepMinutes: 3,
    materialsJson: JSON.stringify([
      "Painter's tape",
      "Toy trucks or cars",
      "Wooden blocks for bridges",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["trucks", "pretend-play", "gross-motor", "low-mess"]),
  },
  {
    slug: "animal-rescue-tape-peel",
    title: "Animal Rescue Tape Peel",
    description:
      "Tape 5–6 small plastic animals or cars to a baking sheet or low table with short strips of painter's tape so your toddler can peel them free.",
    whyItFits:
      "Pincer-grip peeling strengthens tiny fingers while giving a satisfying 'I rescued the truck!' payoff.",
    timeBucket: "quick",
    minAgeMonths: 14,
    maxAgeMonths: 34,
    setting: "indoor",
    energyLevel: "calm",
    prepMinutes: 3,
    materialsJson: JSON.stringify([
      "Painter's tape",
      "Baking sheet",
      "Small plastic animals or cars",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["fine-motor", "problem-solving", "low-mess", "calm-down"]),
  },
  {
    slug: "kitchen-spice-and-whisk-band",
    title: "Pots, Spoons & Rhythm Parade",
    description:
      "Flip two stainless mixing bowls upside down with wooden spoons and march around the room tapping fast, slow, loud, and whisper-quiet.",
    whyItFits:
      "Simple rhythm and tempo games build listening skills, impulse control ('freeze!'), and big giggles in minutes.",
    timeBucket: "quick",
    minAgeMonths: 12,
    maxAgeMonths: 36,
    setting: "indoor",
    energyLevel: "active",
    prepMinutes: 1,
    materialsJson: JSON.stringify([
      "2 mixing bowls or pots",
      "Wooden spoons",
      "Silicone whisk",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["music", "gross-motor", "language", "zero-prep"]),
  },
  {
    slug: "pre-nap-book-nest-wind-down",
    title: "Cozy Pillow Book Nest Wind-Down",
    description:
      "Pile two couch cushions and a soft blanket by a window, pick 3 sturdy board books about trucks or animals, and whisper-narrate the pictures.",
    whyItFits:
      "Signals a predictable calm transition before nap or bedtime while growing toddler vocabulary through pointing and naming.",
    timeBucket: "quick",
    minAgeMonths: 12,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "calm",
    prepMinutes: 1,
    materialsJson: JSON.stringify([
      "3 board books",
      "Soft blanket",
      "Couch cushions",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["reading", "calm-down", "language", "pre-nap"]),
  },
  {
    slug: "sidewalk-chalk-water-paint",
    title: "Sidewalk Water Painting",
    description:
      "Hand your toddler a clean 2-inch paintbrush and a small bucket of plain water to 'paint' the front steps, fence, or driveway.",
    whyItFits:
      "Delivers all the magic of painting with zero stains—and watching wet marks vanish in the sun captivates curious minds.",
    timeBucket: "quick",
    minAgeMonths: 14,
    maxAgeMonths: 42,
    setting: "outdoor",
    energyLevel: "moderate",
    prepMinutes: 2,
    materialsJson: JSON.stringify([
      "Clean paintbrush or foam roller",
      "Small bucket or cup of water",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "hot"]),
    tagsJson: JSON.stringify(["water", "art", "outdoor", "zero-mess"]),
  },
  {
    slug: "laundry-basket-sock-toss",
    title: "Laundry Basket Sock Toss",
    description:
      "Roll 8–10 pairs of clean socks into soft balls and practice tossing, dunking, and dumping them into a laundry basket from a taped line.",
    whyItFits:
      "Burns off indoor wiggles safely while practicing overhand throwing, balance, and counting out loud.",
    timeBucket: "quick",
    minAgeMonths: 15,
    maxAgeMonths: 42,
    setting: "indoor",
    energyLevel: "active",
    prepMinutes: 2,
    materialsJson: JSON.stringify([
      "Laundry basket",
      "8–10 rolled pairs of socks",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["gross-motor", "active", "zero-prep", "counting"]),
  },
  {
    slug: "banana-slicing-kitchen-helper",
    title: "Kitchen Helper: Banana & Berry Prep",
    description:
      "Invite your toddler to peel a banana, slice soft pieces with a toddler-safe nylon or butter knife, and drop them into bowls for snack time.",
    whyItFits:
      "Toddlers beam with pride doing 'real grown-up work,' and practical life tasks naturally build hand strength and patience.",
    timeBucket: "quick",
    minAgeMonths: 18,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "calm",
    prepMinutes: 3,
    materialsJson: JSON.stringify([
      "Ripe banana or strawberries",
      "Toddler-safe nylon knife or butter knife",
      "Small cutting board and bowl",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["kitchen", "practical-life", "fine-motor", "snack"]),
  },
  {
    slug: "puddle-stomp-and-leaf-float",
    title: "Raincoat Puddle Stomp & Leaf Boats",
    description:
      "Pull on rain boots and step outside for a 20-minute mission to stomp the biggest puddles and float leaves or twigs like tiny boats.",
    whyItFits:
      "Turns gray rainy weather into an adventure and lets active toddlers jump, splash, and observe floating vs. sinking.",
    timeBucket: "quick",
    minAgeMonths: 15,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "active",
    prepMinutes: 5,
    materialsJson: JSON.stringify([
      "Rain boots",
      "Waterproof jacket",
      "Dry towel by the door",
    ]),
    weatherFitJson: JSON.stringify(["rainy", "mild"]),
    tagsJson: JSON.stringify(["water", "nature", "gross-motor", "rainy-day"]),
  },

  // =========================================================================
  // 1 HOUR (45–75 min) — 9 activities
  // =========================================================================
  {
    slug: "car-wash-soapy-bin",
    title: "Sudsy Toy Truck Car Wash",
    description:
      "Set out two shallow bins—one with warm soapy bubbles and sponges, one with clear rinse water—and let your toddler wash muddy trucks and plastic animals.",
    whyItFits:
      "Combines two peak toddler favorites (water and vehicles) into a deeply absorbing 45-minute sensory session.",
    timeBucket: "one_hour",
    minAgeMonths: 16,
    maxAgeMonths: 48,
    setting: "either",
    energyLevel: "moderate",
    prepMinutes: 5,
    materialsJson: JSON.stringify([
      "2 shallow plastic bins",
      "Dish soap or tear-free bubbles",
      "Sponges and old toothbrush",
      "Washable toy trucks",
      "Large bath towel",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "hot"]),
    tagsJson: JSON.stringify(["water", "trucks", "sensory", "pretend-play"]),
  },
  {
    slug: "oats-construction-sensory-bin",
    title: "Dry Oats Construction Site",
    description:
      "Pour dry rolled oats into a wide baking dish or bin on a picnic sheet, add scoops, measuring cups, and toy dump trucks for scooping and dumping.",
    whyItFits:
      "Taste-safe dry sensory play lets young toddlers scoop, pour, and haul loads without choking hazards.",
    timeBucket: "one_hour",
    minAgeMonths: 14,
    maxAgeMonths: 36,
    setting: "indoor",
    energyLevel: "calm",
    prepMinutes: 5,
    materialsJson: JSON.stringify([
      "Dry rolled oats",
      "Shallow bin or baking dish",
      "Toy dump trucks & scoops",
      "Large sheet or mat underneath",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["sensory", "trucks", "fine-motor", "taste-safe"]),
  },
  {
    slug: "cardboard-box-tunnel-fort",
    title: "Cardboard Box Tunnel & Reading Cave",
    description:
      "Open both ends of a medium shipping box to make a crawl-through tunnel, decorate it with chunky crayons or stickers, and add a flashlight inside.",
    whyItFits:
      "Crawling through tight spaces stimulates proprioception and sparks joyful peek-a-boo and imaginative hideout play.",
    timeBucket: "one_hour",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "active",
    prepMinutes: 5,
    materialsJson: JSON.stringify([
      "Medium or large cardboard box",
      "Chunky crayons or dot stickers",
      "Small flashlight",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["climbing", "pretend-play", "gross-motor", "art"]),
  },
  {
    slug: "neighborhood-truck-and-dog-walk",
    title: "Slow Neighborhood Construction & Dog Walk",
    description:
      "Take an unhurried loop around the block at toddler pace, stopping to spot garbage trucks, delivery vans, dogs, fire hydrants, and interesting leaves.",
    whyItFits:
      "Short-legged explorers thrive when the walk itself is the destination—naming vehicles and textures builds rich real-world language.",
    timeBucket: "one_hour",
    minAgeMonths: 15,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "active",
    prepMinutes: 5,
    materialsJson: JSON.stringify([
      "Sturdy walking shoes",
      "Stroller or carrier for tired legs",
      "Water bottle & small snack",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "cold"]),
    tagsJson: JSON.stringify(["nature", "trucks", "gross-motor", "language", "outings"]),
  },
  {
    slug: "library-storytime-and-board-books",
    title: "Local Library Picture Book Hunt",
    description:
      "Walk or drive to the neighborhood library children's room, explore the low board-book bins, play at the wooden train table, and pick 4 books to borrow.",
    whyItFits:
      "Free, calm, climate-controlled outing with built-in novelty and gentle exposure to other toddlers.",
    timeBucket: "one_hour",
    minAgeMonths: 12,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "calm",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Library card",
      "Canvas tote bag",
      "Water bottle",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["reading", "outings", "calm-down", "social"]),
  },
  {
    slug: "grocery-store-color-hunt",
    title: "Grocery Store Color & Produce Hunt",
    description:
      "Turn a quick grocery run into a game: ask your toddler to spot something yellow (bananas), red (apples), and green (broccoli) and help drop them in the cart.",
    whyItFits:
      "Transforms an errand into an engaging vocabulary and color-matching outing without needing extra toys.",
    timeBucket: "one_hour",
    minAgeMonths: 18,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "moderate",
    prepMinutes: 5,
    materialsJson: JSON.stringify([
      "Reusable shopping bags",
      "Snack cup for the cart",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["outings", "language", "practical-life", "colors"]),
  },
  {
    slug: "living-room-cushion-obstacle-course",
    title: "Couch Cushion Climbing Course",
    description:
      "Arrange sofa cushions, a rolled yoga mat, and a low ottoman into a safe loop to climb over, balance across, and tumble onto pillows.",
    whyItFits:
      "Channels big climbing energy into a safe indoor circuit that builds balance, core strength, and body awareness.",
    timeBucket: "one_hour",
    minAgeMonths: 15,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "active",
    prepMinutes: 5,
    materialsJson: JSON.stringify([
      "Couch cushions & pillows",
      "Yoga mat or folded blanket",
      "Low sturdy ottoman",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["climbing", "gross-motor", "active", "rainy-day"]),
  },
  {
    slug: "homemade-playdough-bakery",
    title: "Soft Playdough & Garlic Press Bakery",
    description:
      "Set out soft playdough with wooden rolling pins, cookie cutters, muffin tins, and plastic animal footprints to squish, poke, and stamp.",
    whyItFits:
      "Squishing and rolling strengthens hand muscles for future drawing and keeps toddlers seated and focused.",
    timeBucket: "one_hour",
    minAgeMonths: 18,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "calm",
    prepMinutes: 5,
    materialsJson: JSON.stringify([
      "Playdough (store-bought or homemade)",
      "Muffin tin & silicone liners",
      "Rolling pin & chunky cookie cutters",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["sensory", "fine-motor", "art", "pretend-play"]),
  },
  {
    slug: "muffin-baking-stir-and-pour",
    title: "Kitchen Helper: Banana Oat Muffins",
    description:
      "Pre-measure ingredients into small bowls so your toddler can dump them in, mash bananas with a fork, stir the batter, and watch muffins rise in the oven.",
    whyItFits:
      "Multi-step kitchen collaboration teaches turn-taking, pouring, and patience—plus you get toddler-friendly snacks for the week.",
    timeBucket: "one_hour",
    minAgeMonths: 18,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "moderate",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Ripe bananas, oats, flour, eggs/milk",
      "Mixing bowl & wooden spoon",
      "Muffin pan & liners",
      "Step stool",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold"]),
    tagsJson: JSON.stringify(["kitchen", "practical-life", "sensory", "snack"]),
  },

  // =========================================================================
  // 2 HOURS (1.5–2.5 hrs) — 9 activities
  // =========================================================================
  {
    slug: "playground-climb-and-snack-picnic",
    title: "Toddler Playground & Blanket Snack",
    description:
      "Head to a neighborhood playground with low slides, swings, and a sandbox, then wind down on a picnic blanket with fruit and water.",
    whyItFits:
      "Delivers big gross-motor climbing and swinging followed by a calm outdoor refueling ritual that sets up a great nap.",
    timeBucket: "two_hours",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "active",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Sand bucket & shovel",
      "Picnic blanket",
      "Snack box & water bottle",
      "Sun hat & sunscreen",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild"]),
    tagsJson: JSON.stringify(["climbing", "outdoor", "gross-motor", "outings", "social"]),
  },
  {
    slug: "splash-pad-or-backyard-water-table",
    title: "Splash Pad or Backyard Water Table",
    description:
      "Spend a warm morning at a local splash pad or backyard water table with watering cans, floating cups, and sponges, followed by a cozy towel snack.",
    whyItFits:
      "Full-body water exploration cools down hot days and keeps water-loving toddlers happily engaged for well over an hour.",
    timeBucket: "two_hours",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "active",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Swimsuit or quick-dry clothes",
      "Water shoes",
      "2 towels & dry change of clothes",
      "Pouring cups & watering can",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "hot"]),
    tagsJson: JSON.stringify(["water", "sensory", "outdoor", "active", "outings"]),
  },
  {
    slug: "nature-trail-treasure-bucket-walk",
    title: "Nature Path Treasure Bucket Walk",
    description:
      "Bring a small bucket on an easy park trail or creek path to collect pinecones, smooth pebbles, and fallen leaves, stopping to toss stones into water.",
    whyItFits:
      "Collecting 'treasures' gives toddlers a joyful mission while uneven natural ground strengthens ankles and coordination.",
    timeBucket: "two_hours",
    minAgeMonths: 16,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "moderate",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Small sand bucket or basket",
      "Sturdy closed-toe shoes",
      "Water bottle & snacks",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "cold"]),
    tagsJson: JSON.stringify(["nature", "gross-motor", "outdoor", "outings"]),
  },
  {
    slug: "farmers-market-stroll-and-tasting",
    title: "Farmers Market Stroll & Fruit Tasting",
    description:
      "Wander a local farmers market, wave at musicians and dogs, let your toddler pick a basket of berries or a pastry, and eat together on a park bench.",
    whyItFits:
      "Rich sensory sights, smells, and friendly community chatter make farmers markets an effortless two-hour morning outing.",
    timeBucket: "two_hours",
    minAgeMonths: 12,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "moderate",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Stroller or carrier",
      "Tote bag",
      "Wet wipes & water bottle",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild"]),
    tagsJson: JSON.stringify(["outings", "social", "food", "language"]),
  },
  {
    slug: "indoor-play-cafe-or-toddler-gym",
    title: "Indoor Toddler Gym or Soft-Play Visit",
    description:
      "Visit a local community rec center toddler open gym or indoor play space with foam climbers, ball pits, and ride-on cars.",
    whyItFits:
      "Rainy-day lifesaver that lets energetic climbers burn steam safely in a toddler-scaled space.",
    timeBucket: "two_hours",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "active",
    prepMinutes: 15,
    materialsJson: JSON.stringify([
      "Grip socks for toddler & parent",
      "Water bottle & snack",
      "Diaper bag",
    ]),
    weatherFitJson: JSON.stringify(["rainy", "cold", "hot", "mild"]),
    tagsJson: JSON.stringify(["climbing", "active", "outings", "rainy-day", "social"]),
  },
  {
    slug: "fire-station-and-train-spotting",
    title: "Train Station & Fire Truck Spotting Loop",
    description:
      "Walk by a neighborhood fire station or pedestrian bridge over train tracks to wave at passing trains, buses, and trucks, then grab a warm steamer or snack.",
    whyItFits:
      "Real-life big vehicles are pure magic for a 22-month-old and naturally spark conversations about sounds, colors, and wheels.",
    timeBucket: "two_hours",
    minAgeMonths: 15,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "moderate",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Stroller",
      "Light jacket",
      "Snacks & water",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "cold"]),
    tagsJson: JSON.stringify(["trucks", "outings", "language", "outdoor"]),
  },
  {
    slug: "garden-center-and-potting-herbs",
    title: "Plant Nursery Visit & Herb Potting",
    description:
      "Browse a local garden center to smell mint and rosemary, pick out one hardy herb, and pot it together on the porch or kitchen counter with a small trowel.",
    whyItFits:
      "Combines a calm mini-outing with hands-in-the-dirt scooping and watering that your toddler can care for all week.",
    timeBucket: "two_hours",
    minAgeMonths: 18,
    maxAgeMonths: 48,
    setting: "either",
    energyLevel: "moderate",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Small pot & potting soil",
      "Toddler trowel or metal spoon",
      "Small watering can",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild"]),
    tagsJson: JSON.stringify(["nature", "sensory", "outings", "practical-life"]),
  },
  {
    slug: "rainy-day-giant-paper-mural",
    title: "Giant Floor Paper Art & Sticker Mural",
    description:
      "Tape a long sheet of kraft paper across the floor, offer washable dot markers, chunky crayons, and big vehicle stickers, then drive toy cars over the roads you draw.",
    whyItFits:
      "Large-scale drawing lets toddlers use whole-arm movements and transitions smoothly into pretend play.",
    timeBucket: "two_hours",
    minAgeMonths: 16,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "calm",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Roll of kraft paper or flattened cardboard",
      "Painter's tape",
      "Washable dot markers & chunky crayons",
      "Large peelable stickers",
    ]),
    weatherFitJson: JSON.stringify(["rainy", "cold", "hot", "mild", "sunny"]),
    tagsJson: JSON.stringify(["art", "fine-motor", "rainy-day", "trucks"]),
  },
  {
    slug: "duck-pond-and-meadow-picnic",
    title: "Duck Pond Observation & Meadow Picnic",
    description:
      "Stroll to a local park pond to watch ducks, turtles, and ripples in the water (bring oats or peas if permitted, or just observe), followed by lunch on the grass.",
    whyItFits:
      "Gentle wildlife watching encourages quiet curiosity and awe without overwhelming sensory crowds.",
    timeBucket: "two_hours",
    minAgeMonths: 12,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "calm",
    prepMinutes: 10,
    materialsJson: JSON.stringify([
      "Picnic blanket",
      "Lunch or hearty snacks",
      "Water bottle",
      "Stroller",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild"]),
    tagsJson: JSON.stringify(["nature", "animals", "outings", "calm-down"]),
  },

  // =========================================================================
  // HALF / FULL DAY (3+ hrs) — 9 activities
  // =========================================================================
  {
    slug: "botanical-garden-picnic-adventure",
    title: "Botanical Garden & Lawn Picnic",
    description:
      "Explore winding garden paths, bridges, koi ponds, and wide grassy lawns where toddlers can run freely, with a full picnic lunch and shade break.",
    whyItFits:
      "Safe car-free pathways, water features, and open lawns give toddlers hours of sensory discovery at an unhurried family pace.",
    timeBucket: "half_full_day",
    minAgeMonths: 12,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "moderate",
    prepMinutes: 20,
    materialsJson: JSON.stringify([
      "Stroller or wagon",
      "Picnic blanket & packed lunch",
      "Extra clothes & sun hats",
      "Water bottles",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild"]),
    tagsJson: JSON.stringify(["nature", "outings", "outdoor", "water", "picnic"]),
  },
  {
    slug: "childrens-discovery-museum-day",
    title: "Children's Discovery Museum Outing",
    description:
      "Spend a morning exploring toddler-only water tables, climbing structures, pretend grocery markets, and train rooms, followed by lunch nearby.",
    whyItFits:
      "Designed from the ground up for little hands to touch everything—no 'don't touch' stress for parents.",
    timeBucket: "half_full_day",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "active",
    prepMinutes: 20,
    materialsJson: JSON.stringify([
      "Change of shirt for water room",
      "Snacks & water bottles",
      "Stroller or carrier",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["outings", "water", "climbing", "pretend-play", "rainy-day"]),
  },
  {
    slug: "petting-farm-and-tractor-visit",
    title: "Local Petting Farm & Tractor Morning",
    description:
      "Visit a community farm or barnyard to wave at goats, chickens, and pigs, climb on a parked tractor, and picnic under the shade trees.",
    whyItFits:
      "Brings all those animal-sound board books to life and pairs animals with tractors for peak toddler joy.",
    timeBucket: "half_full_day",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "active",
    prepMinutes: 20,
    materialsJson: JSON.stringify([
      "Washable shoes or boots",
      "Hand wipes & sanitizer",
      "Packed lunch & water",
      "Sunscreen & hats",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild"]),
    tagsJson: JSON.stringify(["animals", "trucks", "outings", "outdoor", "nature"]),
  },
  {
    slug: "aquarium-tidepool-wonder-day",
    title: "Aquarium & Touch-Pool Adventure",
    description:
      "Wander slowly through glowing jellyfish galleries, giant kelp tanks, and shallow tide-pool exhibits, taking snack breaks whenever needed.",
    whyItFits:
      "Hypnotic moving fish and cool indoor galleries work wonderfully for rainy, cold, or very hot days.",
    timeBucket: "half_full_day",
    minAgeMonths: 12,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "moderate",
    prepMinutes: 20,
    materialsJson: JSON.stringify([
      "Stroller or carrier",
      "Snacks & water",
      "Light layer (aquariums can be cool)",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["animals", "water", "outings", "rainy-day", "calm-down"]),
  },
  {
    slug: "beach-or-lake-shore-dig-day",
    title: "Beach or Lake Shore Sand & Bucket Day",
    description:
      "Set up a shaded camp near calm shallow water with buckets, dump trucks, and a big blanket for digging moats, collecting shells, and splashing toes.",
    whyItFits:
      "Sand plus water is nature's ultimate open-ended sensory playroom—toddlers can dig and pour for hours.",
    timeBucket: "half_full_day",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "active",
    prepMinutes: 25,
    materialsJson: JSON.stringify([
      "Shade umbrella or pop-up tent",
      "Buckets, shovels & sand trucks",
      "Towels, swimsuits & warm dry clothes",
      "Plenty of snacks & water",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "hot", "mild"]),
    tagsJson: JSON.stringify(["water", "sensory", "trucks", "outdoor", "outings"]),
  },
  {
    slug: "zoo-morning-safari-and-picnic",
    title: "Morning Zoo Safari & Carousel Ride",
    description:
      "Arrive right at opening when animals are active, focus on 3–4 favorite exhibits (elephants, penguins, giraffes) rather than rushing the whole map, and end with a picnic.",
    whyItFits:
      "Picking just a few exhibits keeps a 22-month-old delighted instead of overtired while filling a full morning.",
    timeBucket: "half_full_day",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "active",
    prepMinutes: 20,
    materialsJson: JSON.stringify([
      "Stroller",
      "Packed lunch & snacks",
      "Water bottles & hats",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild"]),
    tagsJson: JSON.stringify(["animals", "outings", "outdoor", "gross-motor"]),
  },
  {
    slug: "ferry-or-scenic-train-mini-trip",
    title: "Ferry Boat or Commuter Train Mini-Adventure",
    description:
      "Take a short round-trip ride on a local ferry or commuter train to a nearby waterfront or town square, eat lunch watching boats or trains, and ride back.",
    whyItFits:
      "For vehicle-obsessed toddlers, the transit ride itself is the headline attraction and builds joyful core memories.",
    timeBucket: "half_full_day",
    minAgeMonths: 16,
    maxAgeMonths: 48,
    setting: "either",
    energyLevel: "moderate",
    prepMinutes: 20,
    materialsJson: JSON.stringify([
      "Compact stroller",
      "Windbreaker jacket",
      "Board book & snacks for waiting",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "cold"]),
    tagsJson: JSON.stringify(["trucks", "outings", "water", "language"]),
  },
  {
    slug: "science-or-natural-history-museum-dinos",
    title: "Natural History Museum & Dinosaur Hall",
    description:
      "Gaze up at giant dinosaur skeletons, explore animal dioramas, and take a break in the museum courtyard or toddler discovery corner.",
    whyItFits:
      "Spacious halls let toddlers toddle safely on bad-weather days while big dinosaurs and animals spark endless pointing.",
    timeBucket: "half_full_day",
    minAgeMonths: 16,
    maxAgeMonths: 48,
    setting: "indoor",
    energyLevel: "moderate",
    prepMinutes: 20,
    materialsJson: JSON.stringify([
      "Stroller",
      "Snacks & water",
      "Diaper bag",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild", "rainy", "cold", "hot"]),
    tagsJson: JSON.stringify(["outings", "animals", "rainy-day", "language"]),
  },
  {
    slug: "backyard-camping-and-water-play-day",
    title: "At-Home Backyard Campout & Picnic Day",
    description:
      "Pitch a pop-up tent or blanket fort outside, rotate between a water-pouring station, chalk roads, a picnic lunch in the tent, and cozy afternoon books.",
    whyItFits:
      "Feels like a special full-day getaway while keeping your own kitchen, bathroom, and nap crib steps away.",
    timeBucket: "half_full_day",
    minAgeMonths: 14,
    maxAgeMonths: 48,
    setting: "outdoor",
    energyLevel: "moderate",
    prepMinutes: 15,
    materialsJson: JSON.stringify([
      "Pop-up tent or sheet fort",
      "Blankets & board books",
      "Water bin & chalk",
      "Picnic lunch",
    ]),
    weatherFitJson: JSON.stringify(["sunny", "mild"]),
    tagsJson: JSON.stringify(["outdoor", "water", "pretend-play", "picnic", "reading"]),
  },
];

export interface SeedResult {
  childrenCount: number;
  activitiesCount: number;
  seededChildId: number;
}

export function seedDatabase(database: AppDatabase): SeedResult {
  const now = Date.now();

  const existingChildren = database.select().from(children).all();
  let seededChildId: number;

  if (existingChildren.length === 0) {
    const insertedChild = database
      .insert(children)
      .values({
        name: "Leo",
        birthdate: getDefaultBirthdateForMonths(22),
        notes: "Curious 22-month-old who loves water, trucks, and climbing",
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: children.id })
      .get();

    seededChildId = insertedChild.id;
  } else {
    const defaultChild =
      existingChildren.find((c) => c.isDefault) ?? existingChildren[0];
    seededChildId = defaultChild.id;
  }

  for (const activity of SEED_ACTIVITIES) {
    database
      .insert(activities)
      .values({
        ...activity,
        isActive: true,
        createdAt: now,
      })
      .onConflictDoNothing({ target: activities.slug })
      .run();
  }

  const [{ value: childrenCount }] = database
    .select({ value: count() })
    .from(children)
    .all();

  const [{ value: activitiesCount }] = database
    .select({ value: count() })
    .from(activities)
    .all();

  return {
    childrenCount,
    activitiesCount,
    seededChildId,
  };
}

const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const result = seedDatabase(getDb());
  console.log(
    `[LittleHours seed] Ready — children: ${result.childrenCount} (default id=${result.seededChildId}), activities: ${result.activitiesCount}`
  );
}

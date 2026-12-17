Your own photographs for the picture strip on the home page
-----------------------------------------------------------
The home page shows six drawings: 1 flood, 2 storm, 3 relief camp, 4 people giving, 5 delivery, 6 thank-you.
To show your own photographs instead:

1. Put the photographs in this folder (frontend/public/slides). Use simple names such as flood.jpg or camp-1.jpg:
   only letters, digits, hyphens and underscores, ending in .jpg, .jpeg, .png or .webp. About 960 by 540 pixels is enough.
2. Open slides.json in this folder and list the names in the order of the six places, for example:
      { "photos": ["flood.jpg", "storm.jpg", "camp-1.jpg", "", "", ""] }
   An empty name ("") keeps the drawing in that place.
3. Upload both to GitHub and deploy again.

Use only photographs you have the right to use, and none that identify victims.

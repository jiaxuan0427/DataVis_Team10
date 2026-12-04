# Hospitalised Injuries from Road Crashes in Australia

An interactive data-story website exploring recorded hospitalised road injury counts in Australia from 2011 to 2021. The project presents five research questions using D3.js visualisations, with explanations and links to the source resources.

## View the website

Open the deployed website: <https://team10-cos30045-data-visualisation.vercel.app/>.

## How the site works

The project is a single-page website. The page views are stored in `index.html`; `js/main.js` switches between them using URL hash links, updates the active navigation state, and supports browser Back and Forward navigation. This keeps navigation within the same page while allowing each view to have its own URL hash.

### Pages and interactions

- **Home:** An illustrated Australian road storyboard has five selectable signs. Selecting a sign previews its research question and destination, and visitors can follow the link to that question. The cloud link opens About Us.
- **Q1 - National Trends:** A D3 chart shows yearly national counts. Visitors can choose a comparison period or custom year range, toggle annotations, explore chart points, and reset the filters.
- **Q2 - Gender and Road-user Differences:** A D3 grouped bar chart compares recorded counts. Visitors can sort road-user groups, choose which gender to display, filter groups, and reset the controls.
- **Q3 - Geographical Distribution:** A D3 choropleth map shows counts for Australia's eight states and territories. Visitors can select a year or use previous/next, play, pause and reset controls, change animation speed, select a jurisdiction, and reorder the jurisdiction ranking. The selected jurisdiction is also shown in a historical trend.
- **Q4 - Age and Road-user Patterns:** A D3 heatmap shows counts across age groups and road-user categories. Visitors can filter either dimension and inspect individual cells.
- **Q5 - Remoteness Distribution:** D3 donut charts compare the distribution across remoteness categories for First Nations and non-Indigenous people. Visitors can explore and select chart segments, then reset the selection.
- **Data Sources:** Four resource cards can be flipped to read more. Previous/Next buttons and keyboard arrow keys move between cards; touch users can swipe. Each card links to its project resource.
- **About Us:** Describes the project, its approach and team.

The shared **Read Aloud** toolbar uses the browser's Web Speech API. Visitors can play, pause, resume or stop reading, and choose a speech speed and available voice. Speech synthesis availability depends on the browser and operating system.

## Project structure

```text
index.html             Page views, navigation, controls and content
css/style.css          Shared layout, responsive styles and visual design
js/main.js             View navigation, menu behaviour and shared controls
js/homepage.js         Road storyboard selection and destination preview
js/data-sources.js     Data Sources card flipping and carousel controls
js/read-aloud.js       Read Aloud controls and visible-content extraction
js/q1.js ... js/q5.js  D3 visualisation logic for research questions 1-5
data/                  CSV data used by the visualisations and resource files
images/                Project images
```

The research-question scripts are separate so each chart can manage its own data, controls, rendering and interactions. D3.js is loaded from its CDN in `index.html`.

## Data and source resources

The charts use the project's prepared CSV files:

- `data/Q1_National_Annual_Injuries.csv`
- `data/Q2 Gender and road-user differences Bar Chart.csv`
- `data/Q3_State_Territory_Hospitalisations.csv`
- `data/Q4 Age and road-user patterns Heatmap.csv`
- `data/Q5 Remoteness distribution Donut Chart.csv`

Original source workbooks and documentation are in `data/resources/`. The Data Sources page provides links to these files. Q3 boundary features are requested from the ABS ASGS 2021 State and Territory generalized layer.

Counts describe recorded hospitalisations; they are not population-adjusted rates. Refer to each question's data notes and the Data Dictionary for context and limitations.

## Accessibility

The site includes semantic page headings, keyboard-operable navigation and chart controls, accessible labels for interactive chart marks, visible focus styling, and a skip-to-content link. The Read Aloud feature supplements standard browser screen-reader support; it does not replace an external screen reader.

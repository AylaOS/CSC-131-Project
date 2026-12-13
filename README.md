# Waste Dashboard & Analytics Website
 
A web platform for collecting, organizing, and visualizing waste collection survey data. Built as a semester-long team project for **CSC 131 – Software Engineering** at California State University, Sacramento (Fall 2026).
 
<!-- Add a screenshot of the dashboard at docs/screenshot.png -->
  
## Features
 
- **Waste survey form:** users submit waste collection data through a web form
- **Cloud database:** submissions are stored in Supabase
- **Dashboard:** displays collected data in clear, easy-to-read visualizations
- **Analysis:** helps users spot trends in the collected information
 
## Tech Stack
 
| Layer | Technology |
|---|---|
| Front end | HTML, CSS, JavaScript |
| Back end | Node.js |
| Database, API & Auth | Supabase |

## Getting Started
 
### Prerequisites
- [Node.js](https://nodejs.org/) and npm
- A Supabase project (URL and anon key)
 
### Setup
```bash
git clone https://github.com/AylaOS/CSC-131-Project.git
cd CSC-131-Project
# [install command]
npm install
```
 
Create a `.env` file with your Supabase credentials:
```
SUPABASE_URL=your-project-url
SUPABASE_ANON_KEY=your-anon-key
```
 
Run locally:
```bash
# [run command]
npm run dev
```

## Development Process
 
The team followed an agile process with sprints, covering requirements gathering, use case modeling, implementation, and testing, and ended with a final presentation in December 2026.
 
**Out of scope:** real-time sensor data integration (FR31) was considered and deliberately left out of this release.
 
## Team
 
| Name | Role | Key Contributions |
|---|---|---|
| Ayla Monera | Team Lead, Back-end Developer | Supabase API integration, database design |
| William Kuch | Front-end Developer | Map page, Dashboard page |
| Alex Benny | Front-end Developer, Back-end Developer | Sign-in and forgot-password pages with email authentication |
| Russel Roper | Front-end Developer | Driver home page, initial survey form, bin-info fields, site styling |
| Gurshan Sidhu | Security & Authentication, Back-end Developer | Role-based access control (admin and driver roles) |
| Ishan Saini | Front-end Developer | Dashboard & Reports page |

 
## Project Status
 
**Completed** (Fall 2026)
 

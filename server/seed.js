require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");
const Session = require("./models/Session");
const Feedback = require("./models/Feedback");
const Notification = require("./models/Notification");
const Meeting = require("./models/Meeting");

// Demo users so Find Peers is never empty during checking.
// All demo users have the same password: demo1234
const demoUsers = [
  {
    name: "Demo User",
    email: "demo@meetconnect.app",
    headline: "Full stack student looking for interview practice",
    bio: "I am learning React and Node. I want regular mock interviews.",
    skills: ["React", "JavaScript", "Node.js", "DSA"],
    interests: ["Frontend", "Web Development"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Monday", startTime: "18:00", endTime: "20:00" },
      { day: "Wednesday", startTime: "18:00", endTime: "20:00" },
      { day: "Saturday", startTime: "10:00", endTime: "12:00" },
    ],
    averageRating: 4.5,
    totalSessions: 4,
  },
  {
    name: "Priya Nair",
    email: "priya@meetconnect.app",
    headline: "Frontend developer, React and JavaScript",
    bio: "I like practising React questions and UI concepts.",
    skills: ["React", "JavaScript", "HTML", "CSS"],
    interests: ["Frontend", "UI Design"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Tuesday", startTime: "19:00", endTime: "21:00" },
      { day: "Sunday", startTime: "11:00", endTime: "13:00" },
    ],
    averageRating: 4.8,
    totalSessions: 9,
  },
  {
    name: "Rahul Verma",
    email: "rahul@meetconnect.app",
    headline: "Preparing for DSA and coding rounds",
    bio: "I practice one DSA topic every day.",
    skills: ["DSA", "Java", "JavaScript"],
    interests: ["Problem Solving", "Web Development"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Monday", startTime: "20:00", endTime: "22:00" },
      { day: "Friday", startTime: "20:00", endTime: "22:00" },
    ],
    averageRating: 4.2,
    totalSessions: 6,
  },
  {
    name: "Sneha Patil",
    email: "sneha@meetconnect.app",
    headline: "Backend developer with Node and MongoDB",
    bio: "Working on APIs and database design.",
    skills: ["Node.js", "MongoDB", "Express", "JavaScript"],
    interests: ["Backend", "Web Development"],
    experienceLevel: "1-2 years",
    availability: [
      { day: "Wednesday", startTime: "19:00", endTime: "21:00" },
      { day: "Saturday", startTime: "15:00", endTime: "17:00" },
    ],
    averageRating: 4.6,
    totalSessions: 11,
  },
  {
    name: "Arjun Mehta",
    email: "arjun@meetconnect.app",
    headline: "Full stack developer",
    bio: "Happy to practice system design basics.",
    skills: ["React", "Node.js", "System Design", "MongoDB"],
    interests: ["Backend"],
    experienceLevel: "3+ years",
    availability: [
      { day: "Thursday", startTime: "18:00", endTime: "20:00" },
    ],
    averageRating: 4.9,
    totalSessions: 18,
  },
  {
    name: "Kavya Reddy",
    email: "kavya@meetconnect.app",
    headline: "Student, learning Python and DSA",
    bio: "Looking for a study partner for interviews.",
    skills: ["Python", "DSA", "SQL"],
    interests: ["Problem Solving", "Data"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Tuesday", startTime: "17:00", endTime: "19:00" },
      { day: "Saturday", startTime: "10:00", endTime: "12:00" },
    ],
    averageRating: 4.0,
    totalSessions: 3,
  },
  {
    name: "Vikram Singh",
    email: "vikram@meetconnect.app",
    headline: "Java developer, HR round practice also welcome",
    bio: "I can help with Java and HR questions.",
    skills: ["Java", "Spring", "SQL", "DSA"],
    interests: ["Backend", "HR Preparation"],
    experienceLevel: "1-2 years",
    availability: [
      { day: "Friday", startTime: "18:00", endTime: "20:00" },
      { day: "Sunday", startTime: "10:00", endTime: "12:00" },
    ],
    averageRating: 4.4,
    totalSessions: 8,
  },
  {
    name: "Ananya Iyer",
    email: "ananya@meetconnect.app",
    headline: "React developer, open for mock interviews",
    bio: "I enjoy frontend interviews and JavaScript deep dives.",
    skills: ["React", "JavaScript", "TypeScript", "CSS"],
    interests: ["Frontend", "Web Development"],
    experienceLevel: "1-2 years",
    availability: [
      { day: "Monday", startTime: "19:00", endTime: "21:00" },
      { day: "Thursday", startTime: "19:00", endTime: "21:00" },
    ],
    averageRating: 4.7,
    totalSessions: 12,
  },
  {
    name: "Rohan Gupta",
    email: "rohan@meetconnect.app",
    headline: "MERN stack learner",
    bio: "Building projects and preparing for placements.",
    skills: ["MongoDB", "Express", "React", "Node.js"],
    interests: ["Web Development", "Frontend"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Wednesday", startTime: "20:00", endTime: "22:00" },
      { day: "Sunday", startTime: "16:00", endTime: "18:00" },
    ],
    averageRating: 4.3,
    totalSessions: 5,
  },
  {
    name: "Ishita Sharma",
    email: "ishita@meetconnect.app",
    headline: "Frontend student, HTML CSS and JavaScript",
    bio: "I want to practice JavaScript interview questions.",
    skills: ["JavaScript", "HTML", "CSS", "React"],
    interests: ["Frontend", "UI Design"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Tuesday", startTime: "18:00", endTime: "20:00" },
      { day: "Saturday", startTime: "11:00", endTime: "13:00" },
    ],
    averageRating: 4.1,
    totalSessions: 4,
  },
  {
    name: "Karan Malhotra",
    email: "karan@meetconnect.app",
    headline: "Backend learner, Node APIs and SQL",
    bio: "Practising backend rounds and database questions.",
    skills: ["Node.js", "Express", "SQL", "JavaScript"],
    interests: ["Backend", "Data"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Monday", startTime: "19:00", endTime: "21:00" },
      { day: "Thursday", startTime: "19:00", endTime: "21:00" },
    ],
    averageRating: 4.0,
    totalSessions: 2,
  },
  {
    name: "Meera Joshi",
    email: "meera@meetconnect.app",
    headline: "Data and Python interview practice",
    bio: "I practice Python, SQL and basic data questions.",
    skills: ["Python", "SQL", "DSA"],
    interests: ["Data", "Problem Solving"],
    experienceLevel: "1-2 years",
    availability: [
      { day: "Wednesday", startTime: "18:00", endTime: "20:00" },
      { day: "Sunday", startTime: "10:00", endTime: "12:00" },
    ],
    averageRating: 4.6,
    totalSessions: 10,
  },
  {
    name: "Nikhil Rao",
    email: "nikhil@meetconnect.app",
    headline: "Full stack developer, MERN projects",
    bio: "Open for full stack and system design practice.",
    skills: ["React", "Node.js", "MongoDB", "System Design"],
    interests: ["Web Development"],
    experienceLevel: "1-2 years",
    availability: [
      { day: "Friday", startTime: "19:00", endTime: "21:00" },
      { day: "Saturday", startTime: "16:00", endTime: "18:00" },
    ],
    averageRating: 4.5,
    totalSessions: 9,
  },
  {
    name: "Divya Menon",
    email: "divya@meetconnect.app",
    headline: "HR round and communication practice",
    bio: "I can practice HR questions and frontend basics.",
    skills: ["JavaScript", "React", "HTML"],
    interests: ["HR Preparation", "Frontend"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Tuesday", startTime: "17:00", endTime: "19:00" },
      { day: "Sunday", startTime: "15:00", endTime: "17:00" },
    ],
    averageRating: 4.4,
    totalSessions: 6,
  },
  {
    name: "Aditya Kulkarni",
    email: "aditya@meetconnect.app",
    headline: "DSA practice partner, Java and Python",
    bio: "Daily DSA practice, happy to do coding rounds.",
    skills: ["DSA", "Java", "Python"],
    interests: ["Problem Solving", "Backend"],
    experienceLevel: "Fresher",
    availability: [
      { day: "Monday", startTime: "17:00", endTime: "19:00" },
      { day: "Wednesday", startTime: "17:00", endTime: "19:00" },
      { day: "Saturday", startTime: "09:00", endTime: "11:00" },
    ],
    averageRating: 4.2,
    totalSessions: 7,
  },
];

async function seedData() {
  // Clear only MeetConnect collections, so seed is safe to run again
  await User.deleteMany({});
  await Session.deleteMany({});
  await Feedback.deleteMany({});
  await Notification.deleteMany({});
  // Old live rooms, chat and code also go, so a clean seed is
  // really clean for screenshots and the submission video.
  await Meeting.deleteMany({});

  const passwordHash = await bcrypt.hash("demo1234", 10);
  const usersWithPassword = demoUsers.map((user) => ({
    ...user,
    // The demo average rating is treated as coming from past sessions,
    // so the first new feedback does not wipe it out
    ratingCount: user.totalSessions,
    passwordHash,
  }));
  await User.insertMany(usersWithPassword);
  console.log("Seed done: " + demoUsers.length + " demo users added");
  console.log("Demo login: demo@meetconnect.app / demo1234");
}

if (require.main === module) {
  mongoose
    .connect(process.env.MONGO_URI)
    .then(seedData)
    .then(() => mongoose.disconnect())
    .catch((error) => {
      console.log("Seed failed", error.message);
      process.exit(1);
    });
}

module.exports = seedData;

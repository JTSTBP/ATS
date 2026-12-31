const express = require("express");
const User = require("../models/Users");
const bcrypt = require("bcryptjs");
const logActivity = require("./logactivity");
const { protect } = require("../middleware/authMiddleware");
const { validateReportingMentors, syncReportingMentors } = require('../services/reportingMentors');

const router = express.Router();
const teams = require("../services/recruitmentTeams");
teams.mount(router, protect);

router.get('/:id/team-profile', protect, async (req, res) => {
  if (!req.user || req.user.isDisabled || !['Mentor', 'Manager'].includes(req.user.designation)) return res.status(403).json({ message: 'Team profile access required' });
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ message: 'Invalid recruiter' });
  try {
    const teamIds = [req.user._id];
    if (req.user.designation === 'Manager') {
      const mentors = await User.find({ designation: 'Mentor', $or: [{ reporter: req.user._id }, { secondary_managers: req.user._id }] }).select('_id').lean();
      teamIds.push(...mentors.map(mentor => mentor._id));
    }
    const recruiter = await User.findOne({ _id: req.params.id, designation: 'Recruiter', $or: [{ reporter: { $in: teamIds } }, { secondary_managers: { $in: teamIds } }] })
      .select('name email designation personalEmail phone phoneNumber department dateOfJoining joinDate dateOfBirth profilePhoto whatsappLink linkedinLink reporter secondary_managers isDisabled disabledAt createdAt')
      .populate('reporter', 'name email designation').populate('secondary_managers', 'name email designation').lean();
    if (!recruiter) return res.status(404).json({ message: 'Recruiter not found in your team' });
    const jobs = await require('../models/Jobs').find({ $or: [{ assignedRecruiters: recruiter._id }, { leadRecruiter: recruiter._id }] })
      .select('title status clientId noOfPositions').populate('clientId', 'companyName clientName name').sort({ createdAt: -1 }).lean();
    res.set('Cache-Control', 'no-store');
    res.json({ recruiter, jobs });
  } catch { res.status(500).json({ message: 'Unable to load recruiter details' }); }
});

// ➕ Create New User
router.post("/", protect, async (req, res) => {
  if(req.user.designation!=="Admin")return res.sendStatus(403);
  try {
    const { name, email, designation, password, reporter, secondary_managers, isAdmin, personalEmail, phoneNumber, phone, department, joinDate, dateOfJoining, dateOfBirth, appPassword } = req.body;

    if (req.body.reportingMentors !== undefined) await validateReportingMentors(req.body.reportingMentors, designation, req.user);
    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "User already exists" });
    }

    const newUser = new User({
      name,
      email,
      designation,
      password,
      reporter: reporter || null,
      secondary_managers: secondary_managers || [],
      isAdmin: isAdmin || false,
      personalEmail,
      phoneNumber,
      phone: phone || (phoneNumber ? phoneNumber.official || phoneNumber.personal : ""),
      department,
      dateOfJoining: dateOfJoining || joinDate,
      joinDate: joinDate || dateOfJoining,
      dateOfBirth,
      appPassword,
    });

    await teams.saveAccount(newUser, req.body);
    if (req.body.reportingMentors !== undefined) await syncReportingMentors(newUser._id, req.body.reportingMentors);
    res.status(201).json(newUser);
  } catch (error) {
    console.error(error);
    res.status(error.status || 500).json({ message: error.status ? error.message : "Server Error" });
  }
});

// 📋 Get All Users
// 📋 Get All Users (with Pagination & Filtering)
router.get("/", async (req, res) => {
  try {
    const { page, limit, search, role, isAdmin, reporter, disabled } = req.query;

    // Build Query
    const query = {};

    // Search (Name or Designation or Email)
    if (search) {
      const searchRegex = new RegExp(search, "i");
      query.$or = [
        { name: searchRegex },
        { designation: searchRegex },
        { email: searchRegex }
      ];
    }
    
    // If disabled filter is true, get only disabled users
    // Otherwise, if any other filter is applied (search, role, reporter), exclude disabled users
    if (disabled === 'true') {
      query.isDisabled = true;
    } else if (search || reporter) {
      query.isDisabled = { $ne: true };
    }

    // Role Filter
    if (role) {
      query.designation = new RegExp(`^${role}$`, "i"); // Case-insensitive exact match
    }

    // Admin Filter
    if (isAdmin !== undefined) {
      query.isAdmin = isAdmin === "true";
    }

    // Reporter Filter
    if (reporter) {
      if (query.$or) {
        query.$and = [
          { $or: query.$or },
          { $or: [{ reporter: reporter }, { secondary_managers: reporter }] }
        ];
        delete query.$or;
      } else {
        query.$or = [{ reporter: reporter }, { secondary_managers: reporter }];
      }
    }

    // If Pagination params are present
    if (page && limit) {
      const pageNum = parseInt(page);
      const limitNum = parseInt(limit);
      const skip = (pageNum - 1) * limitNum;

      const users = await User.find(query)
        .sort({ isDisabled: 1, createdAt: -1 })
        .populate("reporter", "name designation")
        .populate("secondary_managers", "name designation")
        .populate("disabledBy", "name")
        .skip(skip)
        .limit(limitNum);

      const totalUsers = await User.countDocuments(query);

      return res.json({
        users,
        totalUsers,
        totalPages: Math.ceil(totalUsers / limitNum),
        currentPage: pageNum
      });
    }

    // Default: Return All Users (Backward Compatibility)
    const users = await User.find(query)
      .sort({ isDisabled: 1, createdAt: -1 })
      .populate("reporter", "name designation")
      .populate("secondary_managers", "name designation")
      .populate("disabledBy", "name");

    res.json(users);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server Error" });
  }
});

router.put("/:id", protect, require("../services/businessAccess").guardAccount, async (req, res) => {
  if ((req.body.joinDate !== undefined || req.body.dateOfJoining !== undefined) && req.user.designation !== 'Admin' && !req.user.isAdmin) {
    return res.status(403).json({ message: 'Only admins can change the date of joining.' });
  }
  const { name, email, designation, reporter, secondary_managers, password, isAdmin, personalEmail, phoneNumber, phone, department, joinDate, dateOfJoining, dateOfBirth, appPassword, isDisabled } = req.body;

  try {
    let user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: "User not found" });
    if (req.body.reportingMentors !== undefined) await validateReportingMentors(req.body.reportingMentors, designation || user.designation, req.user);

    // Check if email exists but ignore the same user
    const existingUser = await User.findOne({
      email,
      _id: { $ne: req.params.id }
    });

    if (existingUser) {
      return res.status(400).json({ message: "User already exists" });
    }

    user.name = name || user.name;
    user.email = email || user.email;
    user.designation = designation || user.designation;
    user.reporter = reporter || user.reporter;
    if (secondary_managers !== undefined) {
      user.secondary_managers = secondary_managers;
    }
    user.isAdmin = isAdmin !== undefined ? isAdmin : user.isAdmin;
    user.personalEmail = personalEmail || user.personalEmail;
    user.phoneNumber = phoneNumber || user.phoneNumber;
    user.phone = phone || user.phone;
    user.department = department || user.department;
    user.dateOfJoining = dateOfJoining || joinDate || user.dateOfJoining;
    user.joinDate = joinDate || dateOfJoining || user.joinDate;
    user.dateOfBirth = dateOfBirth || user.dateOfBirth;
    user.appPassword = appPassword || user.appPassword;
    user.isDisabled = isDisabled !== undefined ? isDisabled : user.isDisabled;

    // Sync sub-fields if phone is provided
    if (phone && !phoneNumber) {
      if (!user.phoneNumber) user.phoneNumber = {};
      user.phoneNumber.official = phone;
    }

    // Update password if provided
    if (password) {
      user.password = password;
    }

    if (designation && user.isModified("designation") && await teams.Team.exists({manager:user._id})) return res.status(409).json({message:"Replace this team manager first."});
    await teams.saveAccount(user, req.body);
    if (req.body.reportingMentors !== undefined) await syncReportingMentors(user._id, req.body.reportingMentors);
    res.json(user);
  } catch (err) {
    console.log(err);
    res.status(err.status || 500).json({ message: err.status ? err.message : "Server error" });
  }
});


// delete
router.delete("/:id", protect, require("../services/businessAccess").guardAccount, async (req, res) => {
  const userId = req.params.id;

  try {
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ msg: "User not found" });
    }

    if(user.teamId || await teams.Team.exists({manager:userId})) return res.status(409).json({message:"Remove this user from their team first."});
    await User.findByIdAndDelete(userId);
    res.status(200).json({ msg: "User deleted successfully" });
  } catch (err) {
    console.error("Error deleting user:", err);
    res.status(500).json({ msg: "Server error" });
  }
});

// 🔄 Toggle User Status (Enable/Disable)
router.patch("/:id/toggle-status", protect, require("../services/businessAccess").guardAccount, async (req, res) => {
  try {
    const { disabledBy } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: "User not found" });

    user.isDisabled = !user.isDisabled;
    if (user.isDisabled) {
      if (disabledBy) user.disabledBy = disabledBy;
      user.disabledAt = new Date();
    } else {
      user.disabledBy = null;
      user.disabledAt = null;
    }
    await user.save();

    // Re-fetch with populated disabledBy so the frontend gets { _id, name }
    const updatedUser = await User.findById(user._id).populate("disabledBy", "name");

    if (disabledBy) {
      await logActivity(
        disabledBy,
        user.isDisabled ? "DISABLED_USER" : "ENABLED_USER",
        "User Management",
        `User ${user.name} (${user.email}) was ${user.isDisabled ? "disabled" : "enabled"}`,
        user._id,
        "User",
        {
          targetUserId: user._id,
          targetUserName: user.name,
          targetUserEmail: user.email,
        }
      );
    }

    res.json({
      success: true,
      message: `User ${updatedUser.isDisabled ? "disabled" : "enabled"} successfully`,
      isDisabled: updatedUser.isDisabled,
      disabledBy: updatedUser.disabledBy,   // now populated: { _id, name }
      disabledAt: updatedUser.disabledAt
    });
  } catch (err) {
    console.error("Error toggling user status:", err);
    res.status(500).json({ msg: "Server error" });
  }
});





module.exports = router;

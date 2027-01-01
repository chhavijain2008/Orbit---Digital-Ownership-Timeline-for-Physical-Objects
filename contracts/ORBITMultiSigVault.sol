// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title ORBITMultiSigVault
 * @notice On-chain M-of-N Multi-Signature Approval Governance for high-risk ORBIT asset actions.
 * Requires authorized signer consensus before marking protected proposals executable.
 */
contract ORBITMultiSigVault is ReentrancyGuard {
    enum ProposalStatus {
        PENDING,    // 0
        EXECUTED,   // 1
        REJECTED,   // 2
        CANCELLED,  // 3
        EXPIRED     // 4
    }

    struct Proposal {
        uint256 id;
        string assetId;
        string actionType;
        bytes32 actionHash;
        address proposer;
        address target;
        uint256 valueWei;
        bytes data;
        uint256 createdAt;
        uint256 expiresAt;
        uint256 approvals;
        uint256 rejections;
        ProposalStatus status;
    }

    address[] public signers;
    mapping(address => bool) public isSigner;
    uint256 public threshold;

    uint256 private _nextProposalId;
    mapping(uint256 => Proposal) private _proposals;
    mapping(uint256 => mapping(address => uint8)) public votes; // 0 = none, 1 = approved, 2 = rejected

    event SignerAdded(address indexed signer);
    event SignerRemoved(address indexed signer);
    event ThresholdChanged(uint256 threshold);
    event ProposalCreated(
        uint256 indexed proposalId,
        string assetId,
        string actionType,
        bytes32 actionHash,
        address indexed proposer,
        uint256 expiresAt
    );
    event ProposalApproved(uint256 indexed proposalId, address indexed signer, uint256 approvals);
    event ProposalRejected(uint256 indexed proposalId, address indexed signer, uint256 rejections);
    event ProposalExecuted(uint256 indexed proposalId, address indexed executor, uint256 timestamp);
    event ProposalCancelled(uint256 indexed proposalId, address indexed actor);

    modifier onlySigner() {
        require(isSigner[msg.sender], "ORBIT MultiSig: caller is not an authorized signer");
        _;
    }

    modifier onlySelf() {
        require(msg.sender == address(this), "ORBIT MultiSig: configuration requires multisig execution");
        _;
    }

    constructor(address[] memory initialSigners, uint256 requiredThreshold) {
        require(initialSigners.length >= 2, "ORBIT MultiSig: at least 2 signers required");
        require(
            requiredThreshold >= 2 && requiredThreshold <= initialSigners.length,
            "ORBIT MultiSig: invalid threshold"
        );

        for (uint256 i = 0; i < initialSigners.length; i++) {
            address s = initialSigners[i];
            require(s != address(0), "ORBIT MultiSig: zero signer");
            require(!isSigner[s], "ORBIT MultiSig: duplicate signer");
            isSigner[s] = true;
            signers.push(s);
            emit SignerAdded(s);
        }

        threshold = requiredThreshold;
        _nextProposalId = 1;
        emit ThresholdChanged(requiredThreshold);
    }

    function createProposal(
        string calldata assetId,
        string calldata actionType,
        bytes32 actionHash,
        address target,
        uint256 valueWei,
        bytes calldata data,
        uint256 ttlSeconds
    ) external onlySigner returns (uint256) {
        require(bytes(assetId).length > 0, "ORBIT MultiSig: assetId required");
        require(bytes(actionType).length > 0, "ORBIT MultiSig: actionType required");
        require(actionHash != bytes32(0), "ORBIT MultiSig: actionHash required");
        require(ttlSeconds >= 300 && ttlSeconds <= 30 days, "ORBIT MultiSig: TTL must be 5m..30d");

        uint256 proposalId = _nextProposalId++;
        uint256 expiresAt = block.timestamp + ttlSeconds;

        _proposals[proposalId] = Proposal({
            id: proposalId,
            assetId: assetId,
            actionType: actionType,
            actionHash: actionHash,
            proposer: msg.sender,
            target: target,
            valueWei: valueWei,
            data: data,
            createdAt: block.timestamp,
            expiresAt: expiresAt,
            approvals: 1, // Proposer automatically counts as approval #1
            rejections: 0,
            status: ProposalStatus.PENDING
        });

        votes[proposalId][msg.sender] = 1;
        emit ProposalCreated(proposalId, assetId, actionType, actionHash, msg.sender, expiresAt);
        emit ProposalApproved(proposalId, msg.sender, 1);
        return proposalId;
    }

    function approveProposal(uint256 proposalId) external onlySigner {
        Proposal storage p = _proposals[proposalId];
        require(p.id != 0, "ORBIT MultiSig: proposal not found");
        require(p.status == ProposalStatus.PENDING, "ORBIT MultiSig: proposal not pending");
        require(block.timestamp < p.expiresAt, "ORBIT MultiSig: proposal expired");
        require(votes[proposalId][msg.sender] == 0, "ORBIT MultiSig: signer already voted");

        votes[proposalId][msg.sender] = 1;
        p.approvals += 1;
        emit ProposalApproved(proposalId, msg.sender, p.approvals);
    }

    function rejectProposal(uint256 proposalId) external onlySigner {
        Proposal storage p = _proposals[proposalId];
        require(p.id != 0, "ORBIT MultiSig: proposal not found");
        require(p.status == ProposalStatus.PENDING, "ORBIT MultiSig: proposal not pending");
        require(block.timestamp < p.expiresAt, "ORBIT MultiSig: proposal expired");
        require(votes[proposalId][msg.sender] == 0, "ORBIT MultiSig: signer already voted");

        votes[proposalId][msg.sender] = 2;
        p.rejections += 1;
        emit ProposalRejected(proposalId, msg.sender, p.rejections);

        // If remaining possible approvals can no longer meet threshold, auto-reject
        uint256 maxPossibleApprovals = signers.length - p.rejections;
        if (maxPossibleApprovals < threshold) {
            p.status = ProposalStatus.REJECTED;
        }
    }

    function cancelProposal(uint256 proposalId) external onlySigner {
        Proposal storage p = _proposals[proposalId];
        require(p.id != 0, "ORBIT MultiSig: proposal not found");
        require(p.status == ProposalStatus.PENDING, "ORBIT MultiSig: proposal not pending");
        require(msg.sender == p.proposer, "ORBIT MultiSig: only proposer can cancel");
        p.status = ProposalStatus.CANCELLED;
        emit ProposalCancelled(proposalId, msg.sender);
    }

    function executeProposal(uint256 proposalId) external onlySigner nonReentrant {
        Proposal storage p = _proposals[proposalId];
        require(p.id != 0, "ORBIT MultiSig: proposal not found");
        require(p.status == ProposalStatus.PENDING, "ORBIT MultiSig: proposal not pending");
        if (block.timestamp >= p.expiresAt) {
            p.status = ProposalStatus.EXPIRED;
            revert("ORBIT MultiSig: proposal expired");
        }
        require(p.approvals >= threshold, "ORBIT MultiSig: approval threshold not met");

        p.status = ProposalStatus.EXECUTED;

        if (p.target != address(0) && p.data.length > 0) {
            (bool ok, ) = p.target.call{value: p.valueWei}(p.data);
            require(ok, "ORBIT MultiSig: target call failed");
        }

        emit ProposalExecuted(proposalId, msg.sender, block.timestamp);
    }

    function updateThreshold(uint256 newThreshold) external onlySelf {
        require(newThreshold >= 2 && newThreshold <= signers.length, "ORBIT MultiSig: invalid threshold");
        threshold = newThreshold;
        emit ThresholdChanged(newThreshold);
    }

    function getProposal(uint256 proposalId) external view returns (Proposal memory) {
        return _proposals[proposalId];
    }

    function getSigners() external view returns (address[] memory) {
        return signers;
    }

    function nextProposalId() external view returns (uint256) {
        return _nextProposalId;
    }

    receive() external payable {}
}
